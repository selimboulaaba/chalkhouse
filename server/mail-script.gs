/**
 * Chalkhouse mailer: a Google Apps Script web app that sends login codes from your Google account.
 * Setup steps are in README.md, under "Email".
 */

/** Run once from the editor: authorizes sending mail, and logs the value for MAIL_SCRIPT_SECRET. */
function setup() {
  const props = PropertiesService.getScriptProperties();
  let secret = props.getProperty('SECRET');
  if (!secret) {
    secret = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
    props.setProperty('SECRET', secret);
  }
  console.log('MAIL_SCRIPT_SECRET=' + secret);
  console.log('Emails left today: ' + MailApp.getRemainingDailyQuota());
}

/** Apps Script can't set an HTTP status, so the server reads `ok` from the JSON instead. */
function doPost(e) {
  try {
    const secret = PropertiesService.getScriptProperties().getProperty('SECRET');
    const mail = JSON.parse(e.postData.contents);
    if (!secret || mail.secret !== secret) return reply({ ok: false, error: 'wrong secret' });
    MailApp.sendEmail({
      to: mail.to,
      subject: mail.subject,
      body: mail.text,
      htmlBody: mail.html,
      name: 'Chalkhouse',
    });
    return reply({ ok: true });
  } catch (err) {
    return reply({ ok: false, error: String(err) });
  }
}

function reply(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}
