const express = require('express');
const app = express();

const PORT = process.env.PORT || 8080;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.get('/', (req, res) => {
  const { mall_id, shop_no, lang, user_id, user_name } = req.query;
  res.status(200).send(`
    <!doctype html>
    <html lang="ko">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>리일박스 에디터</title>
      </head>
      <body>
        <h1>리일박스 에디터 연결 성공</h1>
        <p>mall_id: ${mall_id || '-'}</p>
        <p>shop_no: ${shop_no || '-'}</p>
        <p>lang: ${lang || '-'}</p>
        <p>user: ${user_name || user_id || '-'}</p>
        <button id="applyBtn" type="button">스킨에 반영</button>
        <pre id="log"></pre>
        <script>
          document.getElementById('applyBtn').addEventListener('click', () => {
            document.getElementById('log').textContent = JSON.stringify({
              ok: true,
              mall_id: ${JSON.stringify(mall_id || null)},
              shop_no: ${JSON.stringify(shop_no || null)}
            }, null, 2);
          });
        </script>
      </body>
    </html>
  `);
});

app.get('/callback', (req, res) => {
  res.status(200).json({
    ok: true,
    code: req.query.code || null,
    state: req.query.state || null
  });
});

app.get('/health', (req, res) => {
  res.status(200).json({ ok: true });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server listening on port ${PORT}`);
});
