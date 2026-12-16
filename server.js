const http = require("http");
const { URL } = require("url");

const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";

function sendJson(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type"
  });
  res.end(JSON.stringify(data));
}

async function exchangeToken(mallId, params) {
  const clientId = process.env.CAFE24_CLIENT_ID || "fDU6TYLkd6VQpPhtQ2hXZH";
  const clientSecret = process.env.CAFE24_CLIENT_SECRET || "";
  if (!clientSecret) {
    return { ok: false, message: "CAFE24_CLIENT_SECRET 환경변수가 없습니다." };
  }

  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  const resp = await fetch(`https://${mallId}.cafe24api.com/api/v2/oauth/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams(params).toString()
  });

  const body = await resp.json().catch(() => ({}));
  return { ok: resp.ok && Boolean(body.access_token), status: resp.status, data: body };
}

const server = http.createServer(async (req, res) => {
  try {
    const parsed = new URL(req.url || "/", `http://${req.headers.host || `localhost:${PORT}`}`);
    const pathname = parsed.pathname;

    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type"
      });
      return res.end();
    }

    if (pathname === "/health" || pathname === "/") {
      return sendJson(res, 200, { ok: true, service: "realbox-auth-connector" });
    }

    if (pathname === "/auth/callback") {
      const mallId = parsed.searchParams.get("mall_id") || "ecudemo414557";
      const code = parsed.searchParams.get("code") || "";
      const redirectUri =
        process.env.CAFE24_REDIRECT_URI ||
        "https://extraordinary-enthusiasm-production-2f35bdc8.up.railway.app/auth/callback";

      if (!code) {
        return sendJson(res, 200, { ok: true, mall_id: mallId, message: "callback ready" });
      }

      const tokenRes = await exchangeToken(mallId, {
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri
      });
      return sendJson(res, 200, { mall_id: mallId, ...tokenRes });
    }

    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not Found");
  } catch (err) {
    console.error("Connector error:", err);
    if (!res.headersSent) {
      sendJson(res, 500, { ok: false, message: err.message });
    }
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Connector listening on ${HOST}:${PORT}`);
});
