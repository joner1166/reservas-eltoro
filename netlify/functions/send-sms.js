const twilio = require("twilio");
const { createClient } = require("@supabase/supabase-js");

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: "Method Not Allowed" };
  }

  let payload = {};
  try {
    payload = JSON.parse(event.body || "{}");
  } catch {
    return { statusCode: 400, body: "Invalid JSON" };
  }

  const { type = "confirm", phone, firstName, dateLabel, timeLabel, guests, cancel_token } = payload;

  if (!phone) return { statusCode: 400, body: "Phone required" };
  if (!cancel_token) return { statusCode: 400, body: "cancel_token required to verify SMS consent" };

  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return { statusCode: 500, body: "Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY" };
  }
  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

  // Gate estricto: solo se manda SMS si la reservación existe y tiene sms_opt_in === true.
  const { data: reservation, error: lookupError } = await supabase
    .from("reservations")
    .select("sms_opt_in")
    .eq("cancel_token", cancel_token)
    .maybeSingle();

  if (lookupError) {
    console.error("Consent lookup error:", lookupError);
    return { statusCode: 500, body: JSON.stringify({ error: lookupError.message }) };
  }
  if (!reservation) {
    return { statusCode: 200, body: JSON.stringify({ success: false, skipped: true, reason: "reservation_not_found" }) };
  }
  if (reservation.sms_opt_in !== true) {
    return { statusCode: 200, body: JSON.stringify({ success: false, skipped: true, reason: "no_consent" }) };
  }

  const name = (firstName || "").trim() || "there";

  const manageLink = `${process.env.URL}/manage?token=${encodeURIComponent(cancel_token)}`;

  const client = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);

  let messageBody = "";

  switch (type) {
    case "waitlist":
      messageBody =
        `Il Toro E La Capra\n\n` +
        `Hi ${name}, you're on our waitlist.\n\n` +
        `Party of ${guests ?? ""}.\n\n` +
        `We'll text you when your table is ready. Thanks for your patience!\n\n` +
        `Msg & data rates may apply. Reply STOP to opt-out.`;
      break;

    case "table_ready":
      messageBody =
        `Il Toro E La Capra\n\n` +
        `Your table is ready, ${name}!\n\n` +
        `Please check in with the hostess within 10 minutes to hold your table.\n\n` +
        `See you soon! Reply STOP to opt-out.`;
      break;

    case "confirm":
    default:
      messageBody =
        `Il Toro E La Capra\n\n` +
        `Reservation Confirmed!\n\n` +
        `Hi ${name}, we look forward to hosting you.\n\n` +
        `Date: ${dateLabel || ""}\n` +
        `Time: ${timeLabel || ""}\n` +
        `Guests: ${guests ?? ""}\n\n` +
        `Need to make changes? Manage or cancel your reservation: ${manageLink}\n\n` +
        `Reply STOP to opt-out.`;
      break;
  }

  try {
    await client.messages.create({
      body: messageBody,
      messagingServiceSid: process.env.TWILIO_MESSAGING_SERVICE_SID,
      to: phone,
    });
    return { statusCode: 200, body: JSON.stringify({ success: true }) };
  } catch (error) {
    console.error("Twilio Error:", error);
    return { statusCode: 500, body: JSON.stringify({ error: error.message }) };
  }
};
