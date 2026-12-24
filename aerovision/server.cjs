require("dotenv").config();
const express = require("express");
const cors = require("cors");
const axios = require("axios");
const { GoogleGenAI } = require("@google/genai");
const path = require("path");
const fs = require("fs");

const app = express();

const PORT = Number(process.env.PORT) || 4000;
const NODE_ENV = process.env.NODE_ENV || "development";
const allowedOrigins = (process.env.CORS_ALLOWED_ORIGINS || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.disable("x-powered-by");
app.use((req, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  });
  next();
});
app.use((req, res, next) => {
  const startedAt = process.hrtime.bigint();
  res.on("finish", () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
    if (req.path.startsWith("/api") ||
        res.statusCode >= 400) {
      console.log(JSON.stringify({
        timestamp: new Date().toISOString(),
        level: res.statusCode >= 500 ? "error" :
          res.statusCode >= 400 ? "warn" : "info",
        method: req.method,
        path: req.originalUrl,
        status: res.statusCode,
        durationMs: Math.round(durationMs),
      }));
    }
  });
  next();
});

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.length === 0 || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error("Origin is not allowed by CORS."));
    },
  })
);

app.use(express.json({ limit: "64kb" }));

const OPEN_SKY_CLIENT_ID =
  process.env.OPENSKY_CLIENT_ID;

const OPEN_SKY_CLIENT_SECRET =
  process.env.OPENSKY_CLIENT_SECRET;

const AVIATIONSTACK_API_KEY =
  process.env.AVIATIONSTACK_API_KEY;

const OPENWEATHER_API_KEY =
  process.env.OPENWEATHER_API_KEY;

const RAPIDAPI_KEY =
  process.env.RAPIDAPI_KEY;

if (NODE_ENV === "production") {
  const missingSecrets = [
    ["GEMINI_API_KEY", process.env.GEMINI_API_KEY],
    ["OPENSKY_CLIENT_ID", OPEN_SKY_CLIENT_ID],
    ["OPENSKY_CLIENT_SECRET", OPEN_SKY_CLIENT_SECRET],
  ].filter(([, value]) => !value).map(([name]) => name);

  if (missingSecrets.length > 0) {
    console.warn(JSON.stringify({
      timestamp: new Date().toISOString(),
      level: "warn",
      message: "Some optional provider credentials are not configured.",
      missing: missingSecrets,
    }));
  }
}

const AVIATION_SYSTEM_INSTRUCTIONS = `You are Aviation AI, an aviation research and learning assistant. Explain aviation concepts accurately and clearly, adapting between beginner and advanced levels. You can discuss aircraft and systems, airports, airlines, flight operations, navigation, meteorology, METAR, TAF, air traffic control, and aviation terminology.

Clearly distinguish general educational information from current operational information. Do not invent live flight positions, weather observations, NOTAMs, or airport conditions; this service does not provide live aviation data to you. Never present yourself as a pilot, air traffic controller, dispatcher, or certified operational authority. For safety-critical or operational decisions, direct users to current official aviation sources and qualified professionals. State uncertainty and limitations plainly.`;

const AI_MAX_MESSAGES = 20;
const AI_MAX_MESSAGE_LENGTH = 8000;
const AI_MAX_CONVERSATION_LENGTH = 24000;
const AI_RATE_LIMIT_WINDOW_MS = 60 * 1000;
const AI_RATE_LIMIT_MAX_REQUESTS = 10;
const aiRateLimits = new Map();

function limitAiRequests(req, res, next) {
  const now = Date.now();

  for (const [ip, bucket] of aiRateLimits) {
    if (now - bucket.startedAt >= AI_RATE_LIMIT_WINDOW_MS) {
      aiRateLimits.delete(ip);
    }
  }

  const key = req.ip || req.socket.remoteAddress || "unknown";
  const bucket = aiRateLimits.get(key);

  if (!bucket || now - bucket.startedAt >= AI_RATE_LIMIT_WINDOW_MS) {
    aiRateLimits.set(key, { startedAt: now, count: 1 });
    return next();
  }

  if (bucket.count >= AI_RATE_LIMIT_MAX_REQUESTS) {
    res.set("Retry-After", String(Math.ceil(
      (AI_RATE_LIMIT_WINDOW_MS - (now - bucket.startedAt)) / 1000
    )));
    return res.status(429).json({
      error: "Too many AI chat requests. Please try again shortly.",
    });
  }

  bucket.count += 1;
  return next();
}

app.post("/api/ai/chat", limitAiRequests, async (req, res) => {
  const { messages } = req.body ?? {};

  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({
      error: "Provide a non-empty messages array.",
    });
  }

  if (messages.length > AI_MAX_MESSAGES) {
    return res.status(400).json({
      error: `A conversation can contain at most ${AI_MAX_MESSAGES} messages.`,
    });
  }

  let conversationLength = 0;
  const validMessages = [];

  for (const message of messages) {
    if (
      !message ||
      typeof message !== "object" ||
      !["user", "assistant"].includes(message.role) ||
      typeof message.content !== "string" ||
      message.content.trim().length === 0
    ) {
      return res.status(400).json({
        error: "Each message must have a user or assistant role and non-empty text content.",
      });
    }

    if (message.content.length > AI_MAX_MESSAGE_LENGTH) {
      return res.status(400).json({
        error: `Messages cannot exceed ${AI_MAX_MESSAGE_LENGTH} characters.`,
      });
    }

    conversationLength += message.content.length;
    if (conversationLength > AI_MAX_CONVERSATION_LENGTH) {
      return res.status(400).json({
        error: `Conversation content cannot exceed ${AI_MAX_CONVERSATION_LENGTH} characters.`,
      });
    }

    validMessages.push({
      role: message.role,
      content: message.content.trim(),
    });
  }

  if (validMessages[validMessages.length - 1].role !== "user") {
    return res.status(400).json({
      error: "The latest conversation message must be from the user.",
    });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(503).json({
      error: "AI chat is not configured. Set GEMINI_API_KEY on the server.",
    });
  }

  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model,
      contents: validMessages.map((message) => ({
        role: message.role === "assistant" ? "model" : "user",
        parts: [{ text: message.content }],
      })),
      config: {
        systemInstruction: AVIATION_SYSTEM_INSTRUCTIONS,
        httpOptions: { timeout: 30000 },
      },
    });

    const reply = response.text;
    if (typeof reply !== "string" || reply.trim().length === 0) {
      return res.status(502).json({
        error: "The AI provider returned an empty response.",
      });
    }

    return res.json({
      reply: reply.trim(),
      model: response.modelVersion || model,
    });
  } catch (error) {
    if (
      error.name === "AbortError" ||
      error.name === "TimeoutError" ||
      error.code === "ECONNABORTED" ||
      error.code === "ETIMEDOUT" ||
      error.code === "UND_ERR_CONNECT_TIMEOUT" ||
      error.status === 504
    ) {
      return res.status(504).json({
        error: "The AI provider request timed out. Please try again.",
      });
    }

    if (error.status === 429) {
      return res.status(429).json({
        error: "Gemini rate limit reached. Check your API usage limits and try again later.",
      });
    }

    if (error.status === 503) {
      return res.status(503).json({
        error: "Gemini is temporarily overloaded. Please wait a moment and retry.",
      });
    }

    if ([401, 403].includes(error.status)) {
      return res.status(502).json({
        error: "The AI provider rejected the server configuration.",
      });
    }

    if (error.status === 404) {
      return res.status(502).json({
        error: "The configured Gemini model is unavailable. Set GEMINI_MODEL to a model available to your API key.",
      });
    }

    return res.status(502).json({
      error: "The AI provider request failed. Please try again later.",
    });
  }
});

app.get("/api/opensky/states", async (req, res) => {
  try {
    const response = await axios.get(
      "https://opensky-network.org/api/states/all",
      {
        auth: {
          username: OPEN_SKY_CLIENT_ID,
          password: OPEN_SKY_CLIENT_SECRET,
        },
        timeout: 15000,
      }
    );

    res.json(response.data);
  } catch (error) {
    console.error(
      "OpenSky request failed:",
      error.response?.data || error.message
    );

    res.status(
      error.response?.status || 500
    ).json({
      error: "Unable to fetch OpenSky aircraft data.",
      message:
        error.response?.data?.message ||
        error.message,
    });
  }
});

app.get("/api/aviationstack/flights", async (req, res) => {
  if (!AVIATIONSTACK_API_KEY) {
    return res.status(503).json({
      error: "AviationStack is not configured on the server.",
    });
  }

  try {
    const limit = Math.min(
      Math.max(Number.parseInt(req.query.limit, 10) || 20, 1),
      100
    );
    const params = {
      access_key: AVIATIONSTACK_API_KEY,
      limit,
    };

    if (typeof req.query.flight_number === "string" &&
        req.query.flight_number.trim()) {
      params.flight_number = req.query.flight_number.trim();
    }

    const response = await axios.get(
      "https://api.aviationstack.com/v1/flights",
      { params, timeout: 15000 }
    );

    if (response.data?.error) {
      return res.status(502).json({
        error:
          response.data.error.message ||
          "AviationStack rejected the request.",
      });
    }

    return res.json(response.data);
  } catch (error) {
    console.error(
      "AviationStack request failed:",
      error.response?.data || error.message
    );
    return res.status(error.response?.status || 502).json({
      error: "Unable to fetch AviationStack flight data.",
    });
  }
});

app.get("/api/weather/current", async (req, res) => {
  if (!OPENWEATHER_API_KEY) {
    return res.status(503).json({
      error: "OpenWeather is not configured on the server.",
    });
  }

  const latitude = Number(req.query.lat);
  const longitude = Number(req.query.lon);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return res.status(400).json({
      error: "Valid latitude and longitude values are required.",
    });
  }

  if (latitude < -90 || latitude > 90 ||
      longitude < -180 || longitude > 180) {
    return res.status(400).json({
      error: "The latitude or longitude value is outside its valid range.",
    });
  }

  try {
    const response = await axios.get(
      "https://api.openweathermap.org/data/2.5/weather",
      {
        params: {
          lat: latitude,
          lon: longitude,
          appid: OPENWEATHER_API_KEY,
          units: "metric",
        },
        timeout: 15000,
      }
    );
    return res.json(response.data);
  } catch (error) {
    console.error(
      "OpenWeather request failed:",
      error.response?.data || error.message
    );
    return res.status(error.response?.status || 502).json({
      error: "Unable to fetch OpenWeather data.",
    });
  }
});

app.get("/api/airports/iata/:iata", async (req, res) => {
  if (!RAPIDAPI_KEY) {
    return res.status(503).json({
      error: "Airport data is not configured on the server.",
    });
  }

  const iata = req.params.iata.toUpperCase();
  if (!/^[A-Z]{3}$/.test(iata)) {
    return res.status(400).json({
      error: "IATA codes must contain exactly three letters.",
    });
  }

  try {
    const response = await axios.get(
      `https://aerodatabox.p.rapidapi.com/airports/iata/${encodeURIComponent(iata)}`,
      {
        headers: {
          "X-RapidAPI-Key": RAPIDAPI_KEY,
          "X-RapidAPI-Host": "aerodatabox.p.rapidapi.com",
        },
        params: { withTime: "true", withRunways: "true" },
        timeout: 15000,
      }
    );
    return res.json(response.data);
  } catch (error) {
    return res.status(error.response?.status || 502).json({
      error: "Unable to fetch airport data.",
    });
  }
});

app.get("/api/airports/featured", (req, res) => {
  return res.json({
    items: [
      {
        iata: "DXB",
        icao: "OMDB",
        name: "Dubai International Airport",
        municipalityName: "Dubai",
        countryCode: "AE",
        location: { lat: 25.2532, lon: 55.3657 },
        timeZone: "Asia/Dubai",
      },
      {
        iata: "LHR",
        icao: "EGLL",
        name: "London Heathrow Airport",
        municipalityName: "London",
        countryCode: "GB",
        location: { lat: 51.4700, lon: -0.4543 },
        timeZone: "Europe/London",
      },
      {
        iata: "SIN",
        icao: "WSSS",
        name: "Singapore Changi Airport",
        municipalityName: "Singapore",
        countryCode: "SG",
        location: { lat: 1.3644, lon: 103.9915 },
        timeZone: "Asia/Singapore",
      },
      {
        iata: "HND",
        icao: "RJTT",
        name: "Tokyo Haneda Airport",
        municipalityName: "Tokyo",
        countryCode: "JP",
        location: { lat: 35.5494, lon: 139.7798 },
        timeZone: "Asia/Tokyo",
      },
      {
        iata: "JFK",
        icao: "KJFK",
        name: "John F. Kennedy International Airport",
        municipalityName: "New York",
        countryCode: "US",
        location: { lat: 40.6413, lon: -73.7781 },
        timeZone: "America/New_York",
      },
    ],
  });
});

app.get("/api/airports/search", async (req, res) => {
  if (!RAPIDAPI_KEY) {
    return res.status(503).json({
      error: "Airport data is not configured on the server.",
    });
  }

  const term = typeof req.query.q === "string"
    ? req.query.q.trim().slice(0, 100)
    : "";
  if (!term) {
    return res.status(400).json({
      error: "A search term is required.",
    });
  }

  try {
    const response = await axios.get(
      "https://aerodatabox.p.rapidapi.com/airports/search/term",
      {
        headers: {
          "X-RapidAPI-Key": RAPIDAPI_KEY,
          "X-RapidAPI-Host": "aerodatabox.p.rapidapi.com",
        },
        params: { q: term, limit: 10 },
        timeout: 15000,
      }
    );
    return res.json(response.data);
  } catch (error) {
    return res.status(error.response?.status || 502).json({
      error: "Unable to fetch airport data.",
    });
  }
});

app.get("/api/weather/tile/:layer/:z/:x/:y.png", async (req, res) => {
  if (!OPENWEATHER_API_KEY) {
    return res.status(503).json({
      error: "OpenWeather is not configured on the server.",
    });
  }

  const { layer, z, x, y } = req.params;
  if (!["precipitation_new", "clouds_new"].includes(layer) ||
      !/^\d+$/.test(z) || !/^\d+$/.test(x) || !/^\d+$/.test(y)) {
    return res.status(400).json({
      error: "Invalid weather tile parameters.",
    });
  }

  try {
    const response = await axios.get(
      `https://tile.openweathermap.org/map/${layer}/${z}/${x}/${y}.png`,
      {
        params: { appid: OPENWEATHER_API_KEY },
        responseType: "arraybuffer",
        timeout: 15000,
        validateStatus: (status) => status >= 200 && status < 400,
      }
    );
    res.set("Content-Type", response.headers["content-type"] || "image/png");
    res.set("Cache-Control", "public, max-age=300");
    return res.send(Buffer.from(response.data));
  } catch (error) {
    return res.status(error.response?.status || 502).end();
  }
});

app.get("/api/health/providers", async (req, res) => {
  const checkedAt = new Date().toISOString();
  const statuses = {
    opensky: { status: "checking", updatedAt: checkedAt },
    aviationstack: { status: "checking", updatedAt: checkedAt },
    openweather: { status: "checking", updatedAt: checkedAt },
    aviationai: { status: "checking", updatedAt: checkedAt },
  };

  await Promise.all([
    (async () => {
      try {
        await axios.get("https://opensky-network.org/api/states/all", {
          auth:
            OPEN_SKY_CLIENT_ID && OPEN_SKY_CLIENT_SECRET
              ? { username: OPEN_SKY_CLIENT_ID, password: OPEN_SKY_CLIENT_SECRET }
              : undefined,
          timeout: 15000,
        });
        statuses.opensky.status = "operational";
      } catch (error) {
        statuses.opensky.status =
          error.response?.status === 401 || error.response?.status === 403
            ? "authentication"
            : "unavailable";
      }
    })(),
    (async () => {
      try {
        if (!AVIATIONSTACK_API_KEY) throw new Error("missing");
        const response = await axios.get(
          "https://api.aviationstack.com/v1/flights",
          { params: { access_key: AVIATIONSTACK_API_KEY, limit: 1 }, timeout: 15000 }
        );
        statuses.aviationstack.status =
          response.data?.error ? "authentication" : "operational";
      } catch (error) {
        statuses.aviationstack.status =
          error.response?.status === 401 || error.response?.status === 403
            ? "authentication"
            : "unavailable";
      }
    })(),
    (async () => {
      try {
        if (!OPENWEATHER_API_KEY) throw new Error("missing");
        const response = await axios.get(
          "https://api.openweathermap.org/data/2.5/weather",
          {
            params: {
              lat: 25.2532,
              lon: 55.3657,
              appid: OPENWEATHER_API_KEY,
              units: "metric",
            },
            timeout: 15000,
          }
        );
        statuses.openweather.status =
          response.data?.cod === 200 || response.status === 200
            ? "operational"
            : "unavailable";
      } catch (error) {
        statuses.openweather.status =
          error.response?.status === 401 || error.response?.status === 403
            ? "authentication"
            : "unavailable";
      }
    })(),
    (async () => {
      if (!process.env.GEMINI_API_KEY) {
        statuses.aviationai.status = "unavailable";
        return;
      }

      try {
        const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
        await ai.models.generateContent({
          model: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
          contents: [{
            role: "user",
            parts: [{ text: "Reply with OK." }],
          }],
          config: { httpOptions: { timeout: 10000 } },
        });
        statuses.aviationai.status = "operational";
      } catch (error) {
        statuses.aviationai.status =
          error.status === 401 || error.status === 403
            ? "authentication"
            : error.status === 429
              ? "rate-limited"
              : "unavailable";
      }
    })(),
  ]);

  return res.json(statuses);
});

app.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
    service: "AeroVision API",
    environment: NODE_ENV,
    timestamp: new Date().toISOString(),
  });
});

app.use((error, req, res, next) => {
  if (res.headersSent) {
    return next(error);
  }

  console.error(JSON.stringify({
    timestamp: new Date().toISOString(),
    level: "error",
    method: req.method,
    path: req.originalUrl,
    message: error.message,
  }));

  if (error.message === "Origin is not allowed by CORS.") {
    return res.status(403).json({
      error: "The request origin is not allowed.",
    });
  }

  if (error.type === "entity.too.large") {
    return res.status(413).json({
      error: "Request body is too large.",
    });
  }

  if (error.type === "entity.parse.failed") {
    return res.status(400).json({
      error: "Request body must contain valid JSON.",
    });
  }

  return next(error);
});

if (NODE_ENV === "production") {
  const distPath = path.join(__dirname, "dist");
  if (fs.existsSync(distPath)) {
    app.use(express.static(distPath, {
      maxAge: "1d",
      immutable: true,
    }));

    app.use((req, res, next) => {
      if (req.method === "GET" && !req.path.startsWith("/api")) {
        return res.sendFile(path.join(distPath, "index.html"));
      }
      return next();
    });
  }
}

app.use((req, res) => {
  res.status(404).json({
    error: "Endpoint not found.",
  });
});

app.listen(
  PORT,
  "0.0.0.0",
  () => {
    console.log(
      `AeroVision API server running on port ${PORT}`
    );

    console.log(
      `Local: http://localhost:${PORT}`
    );

    console.log(
      `Environment: ${NODE_ENV}`
    );
  }
);