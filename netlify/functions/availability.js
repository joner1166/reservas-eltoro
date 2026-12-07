const { createClient } = require("@supabase/supabase-js");

// Mirrors RESTAURANT_HOURS in src/App.jsx — duplicated because Netlify
// Functions here are standalone CommonJS files with no shared import
// from src/.
const RESTAURANT_HOURS = {
  0: { open: "10:00", close: "22:00" },
  1: { open: "11:00", close: "22:00" },
  2: { open: "11:00", close: "22:00" },
  3: { open: "11:00", close: "22:00" },
  4: { open: "11:00", close: "22:00" },
  5: { open: "11:00", close: "23:00" },
  6: { open: "10:00", close: "23:00" },
};

function getDayHours(dateISO) {
  const [y, m, d] = String(dateISO).split("-").map(Number);
  const dow = new Date(y, m - 1, d).getDay();
  return RESTAURANT_HOURS[dow] || null;
}

exports.handler = async (event) => {
  if (event.httpMethod !== "GET") {
    return { statusCode: 405, body: JSON.stringify({ error: "Method Not Allowed" }) };
  }

  const dateISO = event.queryStringParameters?.date;
  if (!dateISO || !/^\d{4}-\d{2}-\d{2}$/.test(dateISO)) {
    return { statusCode: 400, body: JSON.stringify({ error: "Missing or invalid date" }) };
  }

  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return { statusCode: 500, body: JSON.stringify({ error: "Server misconfigured" }) };
  }

  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

  try {
    const hours = getDayHours(dateISO);

    // En El Toro blackout_dates solo tiene bloqueos de día completo
    // (date_iso es PK; type = 'closed' | 'walkin_only'), sin start_time/end_time.
    const { data: blackoutRows, error } = await supabase
      .from("blackout_dates")
      .select("type")
      .eq("date_iso", dateISO);

    if (error) throw error;

    const fullDay = (blackoutRows || [])[0];

    return {
      statusCode: 200,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        open: hours?.open || null,
        close: hours?.close || null,
        fullDayBlocked: !!fullDay,
        fullDayType: fullDay ? fullDay.type || "closed" : null,
        blocks: [],
      }),
    };
  } catch (err) {
    console.error("availability error:", err);
    return { statusCode: 500, body: JSON.stringify({ error: "Something went wrong." }) };
  }
};
