const express = require("express");
const app = express();

const PORT = Number(process.env.PORT) || 3000;

app.use(express.json());

// 서버 생존 및 파라미터 확인용 기본 라우트
app.get("/", (req, res) => {
  res.status(200).send(`
    <!doctype html>
    <html lang="ko">
      <head>
        <meta charset="utf-8" />
        <title>리일박스 에디터</title>
      </head>
      <body>
        <h3>리일박스 에디터 서버 정상 동작</h3>
        <p>mall_id: ${req.query.mall_id || "없음"}</p>
        <p>shop_no: ${req.query.shop_no || "없음"}</p>
      </body>
    </html>
  `);
});

// 콜백 등 기존 경로가 있다면 크래시 안 나게 기본 응답
app.get("/auth/callback", (req, res) => {
  res.status(200).json({ ok: true, query: req.query });
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Server started on port ${PORT}`);
});
