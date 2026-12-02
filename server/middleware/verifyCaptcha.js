
const verifyCaptcha = async (req, res, next) => {
  try {
    const { captchaToken } = req.body;

    if (!captchaToken) {
      return next();
    }

    const secretKey = process.env.RECAPTCHA_SECRET_KEY;

    if (!secretKey) {
      console.error("reCAPTCHA secret key is missing");
      return res.status(500).json({
        message: "CAPTCHA configuration error",
      });
    }

    const response = await fetch(
      "https://www.google.com/recaptcha/api/siteverify",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({
          secret: secretKey,
          response: captchaToken,
        }),
      }
    );

    const result = await response.json();

    if (!result.success) {
      return res.status(400).json({
        message: "CAPTCHA verification failed. Please try again.",
      });
    }

    req.captchaVerified = true;
    next();
  } catch (error) {
    console.error("CAPTCHA verification error:", error);
    return res.status(500).json({
      message: "Unable to verify CAPTCHA",
    });
  }
};

export default verifyCaptcha;
