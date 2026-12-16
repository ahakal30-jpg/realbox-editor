(() => {
  const params = new URLSearchParams(window.location.search);
  const mallId = params.get("mall_id") || "ecudemo414557";

  const root = document.body;
  root.innerHTML = `
    <div style="max-width:520px;margin:24px auto;font-family:sans-serif;">
      <h3>리일박스 심플 에디터 (${mallId})</h3>
      <label>영역 키<br><input id="groupKey" value="realbox_banner_01" style="width:100%;margin:6px 0 12px;"></label>
      <label>이미지 파일 업로드<br><input id="fileInput" type="file" accept="image/*" style="margin:6px 0 12px;"></label>
      <label>업로드된 이미지 URL<br><input id="imgUrl" placeholder="/web/upload/..." style="width:100%;margin:6px 0 12px;"></label>
      <label>링크 URL<br><input id="linkUrl" placeholder="https://..." style="width:100%;margin:6px 0 12px;"></label>
      <button id="saveBtn" type="button">저장</button>
      <pre id="statusMsg" style="background:#f5f5f5;padding:10px;margin-top:12px;"></pre>
    </div>
  `;

  const statusMsg = document.getElementById("statusMsg");
  const imgUrlInput = document.getElementById("imgUrl");

  // 1) 이미지 업로드 후 반환된 URL을 입력란에 반영
  document.getElementById("fileInput").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const formData = new FormData();
    formData.append("file", file);
    formData.append("mall_id", mallId);

    statusMsg.textContent = "이미지 업로드 중...";
    const res = await fetch("/api/upload", { method: "POST", body: formData });
    const data = await res.json();

    if (data.url) {
      imgUrlInput.value = data.url;
      statusMsg.textContent = "업로드 완료: " + data.url;
    } else {
      statusMsg.textContent = "업로드 실패: " + JSON.stringify(data);
    }
  });

  // 2) 그룹별 데이터 저장
  document.getElementById("saveBtn").addEventListener("click", async () => {
    const payload = {
      mall_id: mallId,
      group: document.getElementById("groupKey").value.trim(),
      imageUrl: imgUrlInput.value.trim(),
      linkUrl: document.getElementById("linkUrl").value.trim()
    };

    const res = await fetch("/api/save", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    statusMsg.textContent = "저장 결과: " + JSON.stringify(data);
  });
})();
