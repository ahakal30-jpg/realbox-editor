const storage = multer.diskStorage({
  destination(req, file, cb) {
    const mallId = sanitizeSegment(
      req.headers["x-mall-id"] || req.query?.mall_id || req.body?.mall_id,
      "common"
    );
    const groupId = sanitizeSegment(
      req.headers["x-group-id"] || req.query?.group_id || req.body?.group_id,
      "default"
    );
    const destDir = path.join(UPLOAD_ROOT, mallId, groupId);
    fs.mkdirSync(destDir, { recursive: true });
    cb(null, destDir);
  },
  filename(req, file, cb) {
    const ext = path.extname(file.originalname || "").toLowerCase() || ".png";
    const base = path
      .basename(file.originalname || "image", ext)
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .slice(0, 40);
    cb(null, `${Date.now()}_${base || "img"}${ext}`);
  }
});

function handleUpload(req, res) {
  const uploadedFile =
    req.file ||
    (Array.isArray(req.files) && req.files.length > 0 ? req.files[0] : null);

  if (!uploadedFile) {
    return res.status(400).json({ ok: false, error: "업로드할 파일이 없습니다." });
  }

  const mallId = sanitizeSegment(
    req.headers["x-mall-id"] || req.query?.mall_id || req.body?.mall_id,
    "common"
  );
  const groupId = sanitizeSegment(
    req.headers["x-group-id"] || req.query?.group_id || req.body?.group_id,
    "default"
  );
  const fileUrl = `${PUBLIC_BASE_URL}/${mallId}/${groupId}/${uploadedFile.filename}`;

  return res.status(200).json({
    ok: true,
    url: fileUrl,
    imageUrl: fileUrl,
    fileName: uploadedFile.filename,
    mall_id: mallId,
    group_id: groupId
  });
}

// /<아이디>/<폴더>/<파일명> 또는 더 깊은 하위 폴더 경로 서빙
app.get("/:mallId/:folder/:fileName", (req, res) => {
  return sendUploadedFile(res, [
    req.params.mallId,
    req.params.folder,
    req.params.fileName
  ]);
});

app.get("/:mallId/:folder1/:folder2/:fileName", (req, res) => {
  return sendUploadedFile(res, [
    req.params.mallId,
    req.params.folder1,
    req.params.folder2,
    req.params.fileName
  ]);
});
