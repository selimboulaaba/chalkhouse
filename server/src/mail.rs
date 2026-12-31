//! Outgoing email (login codes). Without SMTP configured, codes go to the log.

use anyhow::{Context, Result};
use lettre::message::{Mailbox, MultiPart};
use lettre::transport::smtp::authentication::Credentials;
use lettre::{AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor};

use crate::config::SmtpConfig;

pub enum Mailer {
    /// Dev mode: log the code at INFO.
    Log,
    Smtp { transport: AsyncSmtpTransport<Tokio1Executor>, from: Mailbox, web_origin: String },
}

impl Mailer {
    pub fn new(smtp: Option<&SmtpConfig>, web_origin: &str) -> Result<Self> {
        let Some(cfg) = smtp else {
            tracing::warn!("SMTP_HOST is empty: login codes will be printed to the log (dev mode)");
            return Ok(Self::Log);
        };
        // Port 465 speaks TLS from the first byte; anything else (587, 25, 2525) upgrades with STARTTLS.
        let builder = if cfg.port == 465 {
            AsyncSmtpTransport::<Tokio1Executor>::relay(&cfg.host)
        } else {
            AsyncSmtpTransport::<Tokio1Executor>::starttls_relay(&cfg.host)
        }
        .with_context(|| format!("invalid SMTP host {}", cfg.host))?
        .port(cfg.port);
        let builder = if cfg.user.is_empty() {
            builder
        } else {
            builder.credentials(Credentials::new(cfg.user.clone(), cfg.pass.clone()))
        };
        let from: Mailbox = cfg.from.parse().with_context(|| format!("SMTP_FROM is not a valid address: {}", cfg.from))?;
        tracing::info!(host = %cfg.host, port = cfg.port, "SMTP mailer configured");
        Ok(Self::Smtp { transport: builder.build(), from, web_origin: web_origin.to_string() })
    }

    pub async fn send_login_code(&self, to: &str, code: &str) -> Result<()> {
        match self {
            Self::Log => {
                tracing::info!(email = %to, code = %code, "login code (dev mode, no SMTP)");
                Ok(())
            }
            Self::Smtp { transport, from, web_origin } => {
                let (plain, html) = login_code_bodies(code, web_origin);
                let msg = Message::builder()
                    .from(from.clone())
                    .to(to.parse().context("invalid recipient address")?)
                    .subject(format!("Your Chalkhouse code: {code}"))
                    .multipart(MultiPart::alternative_plain_html(plain, html))
                    .context("building the email failed")?;
                transport.send(msg).await.context("SMTP send failed")?;
                Ok(())
            }
        }
    }
}

/// Plain-text and HTML bodies. `code` is always 6 digits, so it needs no escaping.
pub fn login_code_bodies(code: &str, web_origin: &str) -> (String, String) {
    let plain = format!(
        "Your Chalkhouse code is {code}. It expires in 10 minutes.\n\n\
         If you didn't ask for it, you can ignore this email.\n\n{web_origin}\n"
    );
    let html = format!(
        "<!doctype html><html><body style=\"margin:0;padding:24px;background:#0F2D57;font-family:Arial,sans-serif;color:#F3EEE2\">\
         <div style=\"max-width:420px;margin:0 auto;background:#071A33;border:1px solid #C9A04E;border-radius:14px;padding:28px\">\
         <h1 style=\"margin:0 0 16px;font-size:22px;color:#C9A04E\">Chalkhouse</h1>\
         <p style=\"margin:0 0 12px\">Your Chalkhouse code is</p>\
         <p style=\"margin:0 0 16px;font-size:34px;letter-spacing:8px;font-weight:bold;color:#F3EEE2\">{code}</p>\
         <p style=\"margin:0 0 20px;color:#9CC3EE\">It expires in 10 minutes.</p>\
         <p style=\"margin:0;font-size:12px;color:#9CC3EE\">If you didn't ask for it, you can ignore this email. \
         <a href=\"{web_origin}\" style=\"color:#9CC3EE\">{web_origin}</a></p>\
         </div></body></html>"
    );
    (plain, html)
}

#[cfg(test)]
mod tests {
    use super::login_code_bodies;

    #[test]
    fn bodies_should_contain_the_code_and_expiry() {
        let (plain, html) = login_code_bodies("123456", "http://localhost:3000");
        assert!(plain.contains("Your Chalkhouse code is 123456. It expires in 10 minutes."));
        assert!(html.contains("123456") && html.contains("10 minutes"));
    }
}
