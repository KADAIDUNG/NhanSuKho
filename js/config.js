/**
 * ============================================================================
 * CẤU HÌNH HỆ THỐNG — CỔNG QUẢN LÝ CÔNG & TĂNG CA KHỐI CÔNG NHÂN (ĐẠI DŨNG)
 * ============================================================================
 * Hướng dẫn triển khai:
 * 1. Mở Google Sheet Công nhân -> Tiện ích mở rộng -> Apps Script.
 * 2. Dán toàn bộ nội dung tệp `apps-script/Mã.gs` vào và Lưu (Ctrl+S).
 * 3. Bấm Triển khai (Deploy) -> Triển khai mới -> Ứng dụng web (Web App):
 *    - Thực thi với tư cách: Tôi (Me)
 *    - Người có quyền truy cập: Bất kỳ ai (Anyone)
 * 4. Copy link `/exec` dán vào `GAS_API_URL` bên dưới.
 */
window.APP_CONFIG = {
  // Link Web App (/exec) sau khi triển khai apps-script/Mã.gs
  GAS_API_URL: "https://script.google.com/macros/s/AKfycbyLLPiR0xL0qjnnmFsRwaupojn4GQgQ9cJo7w4osWaaA6tp8jxN1K_d8F_ekCigHdQzpQ/exec",

  // Đặt true để dùng chế độ xem thử offline (hoặc thêm ?demo=1 vào cuối URL)
  DEMO_MODE: false,

  // Liên kết nhanh tới 4 Google Sheets thực tế
  SHEETS: {
    WORKER_URL: "https://docs.google.com/spreadsheets/d/1npqWvxziAVYe08SSJ_W6sfAW3aXbjYYQ6l0vFtgPwXY/edit?gid=1091352082#gid=1091352082",
    STAFF_URL: "https://docs.google.com/spreadsheets/d/17xyy-zizqOSrUPRibAESimbZM5RlhLVql6mmbKic3mk/edit?gid=638945693#gid=638945693",
    OT_LOG_URL: "https://docs.google.com/spreadsheets/d/1_VlDTuHgBzQhaIWAQJp5OodqHwpPUpSIUtZu4K41hzA/edit?gid=514599121#gid=514599121",
    USER_URL: "https://docs.google.com/spreadsheets/d/1GYvJQu8Y4yeRFcPSrsO3g0q3dklBTdioLnlxfjfoaxY/edit?gid=0#gid=0"
  },

  PAGES: {
    login: "index.html",
    mobile: "mobile.html",
    pc: "pc.html",
    admin: "admin.html"
  }
};
