//! Outgoing email (login codes), through a Google Apps Script or SMTP. With neither configured, codes go to the log.

use std::time::Duration;

use anyhow::{bail, Context, Result};
use lettre::message::{Mailbox, MultiPart};
use lettre::transport::smtp::authentication::Credentials;
use lettre::{AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor};

use serde::Deserialize;
use serde_json::json;

use crate::config::{Config, MailScriptConfig};

/// Apps Script can take several seconds to start.
const SCRIPT_TIMEOUT: Duration = Duration::from_secs(30);

/// What `server/mail-script.gs` answers. The HTTP status is 200 even when sending failed.
#[derive(Deserialize)]
struct ScriptReply {
    ok: bool,
    #[serde(default)]
    error: String,
}

pub enum Mailer {
    /// Dev mode: log the code at INFO.
    Log,
    Script { client: reqwest::Client, script: MailScriptConfig, web_origin: String },
    Smtp { transport: AsyncSmtpTransport<Tokio1Executor>, from: Mailbox, web_origin: String },
}

impl Mailer {
    pub fn new(config: &Config) -> Result<Self> {
        let web_origin = config.web_origin.clone();
        if let Some(script) = config.mail_script.clone() {
            let client = reqwest::Client::builder().timeout(SCRIPT_TIMEOUT).build().context("building the HTTP client failed")?;
            tracing::info!("Apps Script mailer configured");
            return Ok(Self::Script { client, script, web_origin });
        }
        let Some(cfg) = &config.smtp else {
            tracing::warn!("no mailer configured: login codes will be printed to the log (dev mode)");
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
        Ok(Self::Smtp { transport: builder.build(), from, web_origin })
    }

    pub async fn send_login_code(&self, to: &str, code: &str) -> Result<()> {
        match self {
            Self::Log => {
                tracing::info!(email = %to, code = %code, "login code (dev mode, no mailer)");
                Ok(())
            }
            Self::Script { client, script, web_origin } => {
                let (text, html) = login_code_bodies(code, web_origin);
                let body = json!({ "secret": script.secret, "to": to, "subject": subject(code), "text": text, "html": html });
                // The script runs on the POST, then redirects to a one-time URL holding its reply.
                // Errors drop the URL so it stays out of the logs.
                let reply: ScriptReply = client
                    .post(&script.url)
                    .json(&body)
                    .send()
                    .await
                    .and_then(reqwest::Response::error_for_status)
                    .map_err(reqwest::Error::without_url)
                    .context("calling the mail script failed")?
                    .json()
                    .await
                    .map_err(reqwest::Error::without_url)
                    .context("the mail script did not answer with JSON (is it deployed with access set to Anyone?)")?;
                if !reply.ok {
                    bail!("the mail script could not send: {}", reply.error);
                }
                Ok(())
            }
            Self::Smtp { transport, from, web_origin } => {
                let (plain, html) = login_code_bodies(code, web_origin);
                let msg = Message::builder()
                    .from(from.clone())
                    .to(to.parse().context("invalid recipient address")?)
                    .subject(subject(code))
                    .multipart(MultiPart::alternative_plain_html(plain, html))
                    .context("building the email failed")?;
                transport.send(msg).await.context("SMTP send failed")?;
                Ok(())
            }
        }
    }
}

fn subject(code: &str) -> String {
    format!("Your Chalkhouse code: {code}")
}

/// Plain-text and HTML bodies. `code` is always 6 digits, so it needs no escaping.
pub fn login_code_bodies(code: &str, web_origin: &str) -> (String, String) {
    let plain = format!(
        "Your Chalkhouse code is {code}. It expires in 10 minutes.\n\n\
         If you didn't ask for it, you can ignore this email.\n\n{web_origin}\n"
    );
    let html = format!(
        "<!doctype html><html><body style=\"margin:0;padding:32px 16px;background:#141416;font-family:Arial,sans-serif;color:#141416\">\
         <div style=\"max-width:440px;margin:0 auto;background:#F5F5F6;border-radius:28px;padding:36px\">\
         <h1 style=\"margin:0 0 20px;font-size:24px;font-weight:900;color:#141416\">Chalkhouse</h1>\
         <p style=\"margin:0 0 14px\">Your Chalkhouse code is</p>\
         <p style=\"margin:0 0 18px;padding:18px 0 18px 10px;border-radius:999px;background:#FF5A43;text-align:center;font-size:34px;letter-spacing:10px;font-weight:bold;color:#141416\">{code}</p>\
         <p style=\"margin:0 0 24px\">It expires in 10 minutes.</p>\
         <p style=\"margin:0;font-size:13px;color:#505057\">If you didn't ask for it, you can ignore this email. \
         <a href=\"{web_origin}\" style=\"color:#505057\">{web_origin}</a></p>\
         </div></body></html>"
    );
    (plain, html)
}

#[cfg(test)]
mod tests {
    use axum::response::Redirect;
    use axum::routing::{get, post};
    use axum::{Json, Router};
    use serde_json::{json, Value};

    use super::{login_code_bodies, Mailer};
    use crate::config::MailScriptConfig;

    /// A stand-in for Apps Script: handles the POST, then redirects to the reply like Google does.
    async fn script_mailer(secret: &str) -> Mailer {
        let app = Router::new()
            .route(
                "/exec",
                post(|Json(mail): Json<Value>| async move {
                    let complete = mail["to"] == "a@example.com"
                        && mail["subject"] == "Your Chalkhouse code: 123456"
                        && mail["text"].as_str().is_some_and(|t| t.contains("123456"))
                        && mail["html"].as_str().is_some_and(|h| h.contains("123456"));
                    Redirect::to(if mail["secret"] != "right" {
                        "/denied"
                    } else if complete {
                        "/sent"
                    } else {
                        "/incomplete"
                    })
                }),
            )
            // Apps Script answers a redirect with 302, axum's `to` with 303: both become a GET.
            .route("/sent", get(|| async { Json(json!({ "ok": true })) }))
            .route("/incomplete", get(|| async { Json(json!({ "ok": false, "error": "incomplete" })) }))
            .route("/denied", get(|| async { Json(json!({ "ok": false, "error": "wrong secret" })) }));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/exec", listener.local_addr().unwrap());
        tokio::spawn(async move { axum::serve(listener, app).await });
        Mailer::Script {
            client: reqwest::Client::new(),
            script: MailScriptConfig { url, secret: secret.to_string() },
            web_origin: "http://localhost:3000".to_string(),
        }
    }

    #[tokio::test]
    async fn script_should_receive_the_whole_email() {
        script_mailer("right").await.send_login_code("a@example.com", "123456").await.unwrap();
    }

    #[tokio::test]
    async fn script_refusal_should_be_an_error_despite_http_200() {
        let err = script_mailer("wrong").await.send_login_code("a@example.com", "123456").await.unwrap_err();
        assert!(err.to_string().contains("wrong secret"));
    }

    #[test]
    fn bodies_should_contain_the_code_and_expiry() {
        let (plain, html) = login_code_bodies("123456", "http://localhost:3000");
        assert!(plain.contains("Your Chalkhouse code is 123456. It expires in 10 minutes."));
        assert!(html.contains("123456") && html.contains("10 minutes"));
    }
}
