# 3_may\sim-video — LƯỢT 2: ghép video (06/12/2026)
Dự án Remotion "remo" (React 18 · three 0.170). Composition **SimVideo** đọc `timeline.json` của tập:
- cảnh đảo có `shot.dao` → phát clip 3D lượt 1 (`src\dao\DaoView.jsx`) + nhãn thị trấn chiếu từ tệp DAO_CAM; thiếu clip → quay về IsoView pixel cũ;
- bản đồ giấy da (`src\map\`), biểu đồ, thẻ luật/nhân vật, băng sự kiện, đồng hồ năm (`src\hud\`) — chữ Fredoka, khung kem viền mực (`src\hud\style.js`).
- Lệnh render: `node tools/render.mjs --public ..\..\4_tap\epNN\render\public --out ..\..\4_tap\epNN\render\epNN-video-v1.mp4 --gl angle [--frames 0-299]`
  (render.mjs v6: theo khúc 600 khung, tự huỷ khúc treo; tiếng giọng + nhạc + SFX chuẩn −14 LUFS / −1 dBTP; tự tìm ffmpeg).
- Công cụ Python (chạy trên máy Tổng Tham Mưu Trưởng, laptop không cần Python): dao_plan.py · timeline.py · audio_gen.py · align_stt.py · tts_chunks.py · render_video.py.
