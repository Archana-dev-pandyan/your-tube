const BREVO_URL = "https://api.brevo.com/v3/smtp/email";

const send = async ({ to, subject, html }) => {
  const key = process.env.BREVO_API_KEY;
  const from = process.env.MAIL_FROM || process.env.MAIL_USER;

  if (!key || !from) {
    throw new Error("Email is not configured (BREVO_API_KEY / MAIL_FROM)");
  }

  const res = await fetch(BREVO_URL, {
    method: "POST",
    headers: {
      "api-key": key,
      "content-type": "application/json",
      accept: "application/json",
    },
    body: JSON.stringify({
      sender: { name: "YourTube", email: from },
      to: [{ email: to }],
      subject,
      htmlContent: html,
    }),
    signal: AbortSignal.timeout(10000),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Brevo ${res.status}: ${text.slice(0, 200)}`);
  }
};

export const sendInvoiceMail = async (to, sub) => {
  const html = `
    <h2>Payment receipt: ${sub.invoiceNumber}</h2>
    <p>Thank you for subscribing to <b>${sub.plan.toUpperCase()}</b> (${sub.period}).</p>
    <table cellpadding="6" border="1" style="border-collapse:collapse">
      <tr><td>Order ID</td><td>${sub.orderId}</td></tr>
      <tr><td>Payment ID</td><td>${sub.paymentId}</td></tr>
      <tr><td>Amount</td><td>${sub.amount} ${sub.currency}</td></tr>
      <tr><td>Status</td><td>${sub.status}</td></tr>
      <tr><td>Valid from</td><td>${sub.startDate.toDateString()}</td></tr>
      <tr><td>Valid until</td><td>${sub.expiryDate.toDateString()}</td></tr>
    </table>
    <p>Need help? Contact ${process.env.MAIL_FROM || process.env.MAIL_USER}</p>`;

  await send({ to, subject: `Your YourTube invoice ${sub.invoiceNumber}`, html });
};

export const sendOtpMail = async (to, otp, reasons = []) => {
  const html = `
    <h2>Your verification code</h2>
    <p style="font-size:28px;letter-spacing:6px"><b>${otp}</b></p>
    <p>It expires in 10 minutes.</p>
    <p>We asked for it because: ${reasons.join(", ")}.</p>
    <p>If this wasn't you, ignore this email and secure your Google account.</p>`;

  await send({ to, subject: "Your YourTube verification code", html });
};