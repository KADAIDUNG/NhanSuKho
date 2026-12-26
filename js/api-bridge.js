/**
 * ============================================================================
 * CẦU NỐI API, QUẢN LÝ PHIÊN ĐĂNG NHẬP & CHẾ ĐỘ XEM THỬ TƯƠNG TÁC (v2.0)
 * ============================================================================
 */
(function (global) {
  "use strict";

  var SESSION_KEY = "dd_worker_portal_session_v2";
  var DEMO_DB_KEY = "dd_worker_portal_demo_db_v2";

  // --------------------------------------------------------------------------
  // 1. TIỆN ÍCH DÙNG CHUNG (AppUtils)
  // --------------------------------------------------------------------------
  function pad2(n) {
    return (n < 10 ? "0" : "") + n;
  }

  function todayIso() {
    var d = new Date();
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
  }

  function currentMonthKey() {
    var d = new Date();
    return d.getFullYear() + "-" + pad2(d.getMonth() + 1);
  }

  function formatDisplayDate(iso) {
    var m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? (m[3] + "/" + m[2] + "/" + m[1]) : String(iso || "");
  }

  function getWeekdayVi(iso) {
    var m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return "";
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return ["Chủ Nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"][d.getDay()];
  }

  function isSundayIso(iso) {
    var m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return false;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getDay() === 0;
  }

  function calcHours(startStr, endStr, isSunday) {
    var sm = String(startStr || "").match(/^(\d{1,2}):(\d{2})$/);
    var em = String(endStr || "").match(/^(\d{1,2}):(\d{2})$/);
    if (!sm || !em) return 0;
    var sMin = parseInt(sm[1], 10) * 60 + parseInt(sm[2], 10);
    var eMin = parseInt(em[1], 10) * 60 + parseInt(em[2], 10);
    if (eMin === sMin) return 0;
    if (eMin < sMin) eMin += 24 * 60;
    var h = (eMin - sMin) / 60;
    if (sMin <= 11 * 60 + 30 && eMin >= 13 * 60) {
      h = Math.max(0, h - (isSunday ? 1.5 : 1));
    }
    return Math.round(h * 2) / 2;
  }

  function escHtml(str) {
    return String(str === null || str === undefined ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function round2(val) {
    var n = parseFloat(val) || 0;
    return Math.round((n + Number.EPSILON) * 100) / 100;
  }

  function formatHours(val) {
    var n = round2(val);
    return Number.isInteger(n) ? String(n) : String(n).replace(/\.0+$/, "");
  }

  function initials(name) {
    var parts = String(name || "?").trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return "?";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function downloadCsv(filename, headers, rows) {
    var escapeCell = function (v) {
      var s = String(v === null || v === undefined ? "" : v);
      if (/^[=@\t\r]/.test(s)) s = "'" + s;
      if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
      return s;
    };
    var lines = [headers.map(escapeCell).join(",")];
    for (var i = 0; i < rows.length; i++) {
      lines.push(rows[i].map(escapeCell).join(","));
    }
    var blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  var SHIFT_LABELS = {
    CA1: "Ca 1 (07:30–16:30)",
    CA2A: "Ca 2A (16:30–00:30)",
    CA2B: "Ca 2B (18:30–02:30)",
    CA3: "Ca 3 (23:00–07:00)"
  };

  var LEAVE_LABELS = {
    PP: "Phép năm cả ngày (PP)",
    P: "Phép năm nửa ngày (P)",
    KL: "Nghỉ không lương (KL)",
    NL: "Nghỉ lễ (NL)",
    OM: "Nghỉ ốm",
    KLD: "Nghỉ không lý do",
    CD: "Nghỉ chế độ",
    TS: "Nghỉ thai sản"
  };

  // --------------------------------------------------------------------------
  // 2. CẤU HÌNH & QUẢN LÝ PHIÊN (AppAuth)
  // --------------------------------------------------------------------------
  function getConfig() {
    var cfg = global.APP_CONFIG || {};
    return {
      GAS_API_URL: String(cfg.GAS_API_URL || "").trim(),
      DEMO_MODE: Boolean(cfg.DEMO_MODE),
      SHEETS: Object.assign({
        WORKER_URL: "https://docs.google.com/spreadsheets/d/1npqWvxziAVYe08SSJ_W6sfAW3aXbjYYQ6l0vFtgPwXY/edit?gid=1091352082#gid=1091352082",
        STAFF_URL: "https://docs.google.com/spreadsheets/d/17xyy-zizqOSrUPRibAESimbZM5RlhLVql6mmbKic3mk/edit?gid=638945693#gid=638945693",
        OT_LOG_URL: "https://docs.google.com/spreadsheets/d/1_VlDTuHgBzQhaIWAQJp5OodqHwpPUpSIUtZu4K41hzA/edit?gid=514599121#gid=514599121",
        USER_URL: "https://docs.google.com/spreadsheets/d/1GYvJQu8Y4yeRFcPSrsO3g0q3dklBTdioLnlxfjfoaxY/edit?gid=0#gid=0"
      }, cfg.SHEETS || {}),
      PAGES: Object.assign({ login: "index.html", mobile: "mobile.html", pc: "pc.html", admin: "admin.html" }, cfg.PAGES || {})
    };
  }

  function isDemoMode() {
    try {
      var params = new URLSearchParams(global.location.search || "");
      if (params.get("demo") === "1") return true;
      if (params.get("demo") === "0") return false;
    } catch (_) {}
    return getConfig().DEMO_MODE;
  }

  function withDemoParam(url) {
    if (!isDemoMode()) return url;
    return url + (url.indexOf("?") === -1 ? "?demo=1" : "&demo=1");
  }

  function saveSession(session) {
    if (!session || !session.maNV) return;
    var payload = JSON.stringify({
      maNV: String(session.maNV).trim(),
      hoTen: String(session.hoTen || "").trim(),
      role: String(session.role || "worker").trim().toLowerCase(),
      rawRole: String(session.rawRole || "1").trim(),
      roleLabel: String(session.roleLabel || "Công nhân").trim(),
      scope: String(session.scope || (session.role === "office" ? "staff" : "worker")).trim().toLowerCase(),
      xuongPhong: String(session.xuongPhong || "PHÒNG KHO").trim(),
      boPhan: String(session.boPhan || "KHO").trim(),
      toNhom: String(session.toNhom || "KHO").trim(),
      viTri: String(session.viTri || "Công nhân").trim(),
      loggedAt: Date.now()
    });
    try { global.localStorage.setItem(SESSION_KEY, payload); } catch (_) {}
    try { global.sessionStorage.setItem(SESSION_KEY, payload); } catch (_) {}
  }

  function getSession() {
    var raw = null;
    try { raw = global.localStorage.getItem(SESSION_KEY); } catch (_) {}
    if (!raw) {
      try { raw = global.sessionStorage.getItem(SESSION_KEY); } catch (_) {}
    }
    var session = null;
    if (raw) {
      try { session = JSON.parse(raw); } catch (_) { session = null; }
    }
    return session && session.maNV ? session : null;
  }

  function clearSession() {
    try { global.localStorage.removeItem(SESSION_KEY); } catch (_) {}
    try { global.sessionStorage.removeItem(SESSION_KEY); } catch (_) {}
  }

  function goToPage(pageKey, extraQuery) {
    var pages = getConfig().PAGES;
    var target = pages[pageKey] || pageKey;
    if (extraQuery) {
      target += (target.indexOf("?") === -1 ? "?" : "&") + extraQuery;
    }
    global.location.href = withDemoParam(target);
  }

  function logout() {
    clearSession();
    goToPage("login");
  }

  function requireMobileSession() {
    var session = getSession();
    if (!session && isDemoMode()) {
      session = {
        maNV: "600022",
        hoTen: "PHẠM QUỐC TÀI",
        role: "leader",
        rawRole: "leader",
        roleLabel: "Tổ trưởng",
        xuongPhong: "PHÒNG KHO",
        boPhan: "KHO",
        toNhom: "KHO",
        viTri: "Thợ Phụ"
      };
      saveSession(session);
    }
    if (!session) {
      goToPage("login");
      return null;
    }
    document.body.setAttribute("data-manv", session.maNV);
    document.body.setAttribute("data-role", session.role);
    return session;
  }

  function requirePcSession() {
    var session = getSession();
    if (!session && isDemoMode()) {
      session = {
        maNV: "103476",
        hoTen: "TRỊNH VĂN HƯNG",
        role: "quanly",
        rawRole: "quanly",
        roleLabel: "Quản lý",
        xuongPhong: "PHÒNG KHO",
        boPhan: "KHO",
        toNhom: "QUẢN LÝ",
        viTri: "Quản lý kho"
      };
      saveSession(session);
    }
    if (!session) {
      goToPage("login");
      return null;
    }
    if (session.role !== "admin" && session.role !== "quanly") {
      goToPage("mobile");
      return null;
    }
    return session;
  }

  function requireSuperAdminSession() {
    var session = getSession();
    if (!session && isDemoMode()) {
      session = {
        maNV: "601679",
        hoTen: "ĐỖ ANH KIỆT",
        role: "admin",
        rawRole: "admin",
        roleLabel: "Quản trị viên",
        xuongPhong: "PHÒNG KHO",
        boPhan: "KHO",
        toNhom: "QUẢN TRỊ",
        viTri: "Quản trị viên"
      };
      saveSession(session);
    }
    if (!session) {
      goToPage("login");
      return null;
    }
    if (session.role !== "admin") {
      goToPage(session.role === "quanly" ? "pc" : "mobile");
      return null;
    }
    return session;
  }

  // --------------------------------------------------------------------------
  // 3. DỮ LIỆU XEM THỬ TƯƠNG TÁC (KHỚP 100% CẤU TRÚC SHEET CÔNG NHÂN THẬT)
  // --------------------------------------------------------------------------
  function buildDefaultDemoDb() {
    var month = currentMonthKey();
    var parts = month.split("-");
    var y = Number(parts[0]);
    var mo = Number(parts[1]);
    var maxDay = Math.min(new Date().getDate(), 26);
    if (maxDay < 10) maxDay = 15;

    var users = [
      { maNV: "601679", hoTen: "ĐỖ ANH KIỆT",       role: "admin",  rawRole: "admin",  roleLabel: "Quản trị viên", xuongPhong: "PHÒNG KHO",       boPhan: "KHO",        toNhom: "QUẢN TRỊ",               viTri: "Quản trị viên",       trangThai: "Đang làm việc", ngayVao: "01/08/2024", ngayChinhThuc: "01/10/2024" },
      { maNV: "601644", hoTen: "NGUYỄN THỊ CẨM LY", role: "quanly", rawRole: "quanly", roleLabel: "Quản lý",       xuongPhong: "PHÒNG KHO",       boPhan: "KHO",        toNhom: "QUẢN LÝ",                viTri: "Quản lý Kho",         trangThai: "Đang làm việc", ngayVao: "10/06/2024", ngayChinhThuc: "10/08/2024" },
      { maNV: "103476", hoTen: "TRỊNH VĂN HƯNG",    role: "quanly", rawRole: "quanly", roleLabel: "Quản lý",       xuongPhong: "PHÒNG KHO",       boPhan: "KHO",        toNhom: "QUẢN LÝ",                viTri: "Quản lý kho",         trangThai: "Đang làm việc", ngayVao: "01/08/2024", ngayChinhThuc: "01/08/2024" },
      { maNV: "600022", hoTen: "PHẠM QUỐC TÀI",     role: "leader", rawRole: "leader", roleLabel: "Tổ trưởng",     xuongPhong: "PHÒNG KHO",       boPhan: "KHO",        toNhom: "KHO",                    viTri: "Thợ Phụ (Tổ trưởng)", trangThai: "Đang làm việc", ngayVao: "04/09/2024", ngayChinhThuc: "01/01/2025" },
      { maNV: "600007", hoTen: "TRẦN VĂN HÙNG",     role: "worker", rawRole: "1",      roleLabel: "Công nhân",     xuongPhong: "PHÒNG KHO",       boPhan: "KHO",        toNhom: "KHO",                    viTri: "Thợ Phụ",             trangThai: "Đang làm việc", ngayVao: "26/08/2024", ngayChinhThuc: "01/12/2024" },
      { maNV: "600025", hoTen: "LÊ NHỚ",            role: "worker", rawRole: "1",      roleLabel: "Công nhân",     xuongPhong: "PHÒNG KHO",       boPhan: "KHO",        toNhom: "KHO",                    viTri: "Thợ Phụ kho",         trangThai: "Đang làm việc", ngayVao: "04/09/2024", ngayChinhThuc: "01/01/2025" },
      { maNV: "600148", hoTen: "HỒ TIẾN GIÀU",      role: "worker", rawRole: "1",      roleLabel: "Công nhân",     xuongPhong: "PHÒNG KHO",       boPhan: "KHO",        toNhom: "KHO",                    viTri: "Thợ Phụ",             trangThai: "Đang làm việc", ngayVao: "21/07/2025", ngayChinhThuc: "01/10/2025" },
      { maNV: "600588", hoTen: "ĐỖ NGỌC THẾ ANH",   role: "worker", rawRole: "1",      roleLabel: "Công nhân",     xuongPhong: "PHÒNG KHO",       boPhan: "KHO",        toNhom: "KHO",                    viTri: "Phụ kho",             trangThai: "Đang làm việc", ngayVao: "10/01/2026", ngayChinhThuc: "01/03/2026" },
      { maNV: "600997", hoTen: "HOÀNG THANH GIANG", role: "worker", rawRole: "1",      roleLabel: "Công nhân",     xuongPhong: "PHÒNG KHO",       boPhan: "KHO",        toNhom: "KHO",                    viTri: "Phụ Kho",             trangThai: "Đang làm việc", ngayVao: "27/03/2026", ngayChinhThuc: "01/05/2026" },
      { maNV: "601465", hoTen: "PHAN VĂN KHANG",    role: "worker", rawRole: "1",      roleLabel: "Công nhân",     xuongPhong: "PHÒNG KHO",       boPhan: "KHO",        toNhom: "KHO",                    viTri: "Phụ kho",             trangThai: "Đang làm việc", ngayVao: "16/06/2026", ngayChinhThuc: "01/08/2026" },
      { maNV: "601739", hoTen: "HUỲNH HỮU KHANG",   role: "worker", rawRole: "1",      roleLabel: "Công nhân",     xuongPhong: "PHÒNG KHO",       boPhan: "KHO",        toNhom: "KHO",                    viTri: "Phụ Kho",             trangThai: "Đang làm việc", ngayVao: "20/08/2026", ngayChinhThuc: "19/10/2026" },
      { maNV: "600024", hoTen: "NGUYỄN NGỌC HIẾU",  role: "worker", rawRole: "1",      roleLabel: "Công nhân",     xuongPhong: "PHÒNG KH & ĐPSX", boPhan: "VẬN CHUYỂN", toNhom: "NHÓM VẬN CHUYỂN NỘI BỘ", viTri: "Thợ Phụ/Lái xe nâng", trangThai: "Đang làm việc", ngayVao: "04/09/2024", ngayChinhThuc: "01/01/2025" },
      { maNV: "600238", hoTen: "LÊ THANH PHONG",    role: "worker", rawRole: "1",      roleLabel: "Công nhân",     xuongPhong: "PHÒNG KH & ĐPSX", boPhan: "VẬN CHUYỂN", toNhom: "NHÓM VẬN CHUYỂN NỘI BỘ", viTri: "Lái Xe Nâng",         trangThai: "Đang làm việc", ngayVao: "17/09/2025", ngayChinhThuc: "01/11/2025" },
      { maNV: "600395", hoTen: "NGUYỄN VĂN DẰN",    role: "worker", rawRole: "1",      roleLabel: "Công nhân",     xuongPhong: "PHÒNG KH & ĐPSX", boPhan: "VẬN CHUYỂN", toNhom: "NHÓM VẬN CHUYỂN NỘI BỘ", viTri: "Lái xe Nâng",         trangThai: "Đang làm việc", ngayVao: "01/12/2025", ngayChinhThuc: "01/02/2026" },
      { maNV: "600060", hoTen: "BÙI THỊ NHƯ Ý",     role: "office", rawRole: "0",      roleLabel: "Nhân viên văn phòng", xuongPhong: "PHÒNG KHO VẬN", boPhan: "VĂN PHÒNG",  toNhom: "VĂN PHÒNG KHO",          viTri: "Nhân viên kho",       trangThai: "Đang làm việc", ngayVao: "01/09/2024", ngayChinhThuc: "01/11/2024" },
      { maNV: "600243", hoTen: "LÝ TUẤN ANH",       role: "office", rawRole: "0",      roleLabel: "Nhân viên văn phòng", xuongPhong: "PHÒNG KHO VẬN", boPhan: "VĂN PHÒNG",  toNhom: "VĂN PHÒNG KHO",          viTri: "Nhân viên kho",       trangThai: "Đang làm việc", ngayVao: "01/10/2024", ngayChinhThuc: "01/12/2024" },
      { maNV: "600646", hoTen: "NGUYỄN VĂN HẢI",    role: "office", rawRole: "0",      roleLabel: "Nhân viên văn phòng", xuongPhong: "PHÒNG KHO VẬN", boPhan: "VĂN PHÒNG",  toNhom: "VĂN PHÒNG KHO",          viTri: "Nhân viên kho",       trangThai: "Đang làm việc", ngayVao: "15/01/2025", ngayChinhThuc: "15/03/2025" },
      { maNV: "600860", hoTen: "LÝ TẤN TÀI",        role: "office", rawRole: "0",      roleLabel: "Nhân viên văn phòng", xuongPhong: "PHÒNG KHO VẬN", boPhan: "VĂN PHÒNG",  toNhom: "VĂN PHÒNG KHO",          viTri: "Nhân viên kho",       trangThai: "Đang làm việc", ngayVao: "01/03/2025", ngayChinhThuc: "01/05/2025" },
      { maNV: "600132", hoTen: "PHÙNG NGỌC HUY",    role: "office", rawRole: "0",      roleLabel: "Nhân viên văn phòng", xuongPhong: "PHÒNG KHO VẬN", boPhan: "VĂN PHÒNG",  toNhom: "VĂN PHÒNG KHO",          viTri: "Nhân viên kho",       trangThai: "Đang làm việc", ngayVao: "01/09/2024", ngayChinhThuc: "01/11/2024" }
    ];

    var workers = users.filter(function (u) { return u.role === "worker" || u.role === "leader"; });
    var staff = users.filter(function (u) { return u.role === "office"; });
    var entries = [];
    var sampleReasons = [
      "Soạn thép, xuất vật tư dự án Đóng tàu",
      "Bốc xếp và kiểm đếm hàng nhập kho VLH",
      "Tăng ca xe nâng hỗ trợ chuyền sản xuất VT2",
      "Dọn dẹp, sắp xếp bãi vật tư ngoài trời"
    ];

    for (var day = 1; day <= maxDay; day++) {
      var iso = y + "-" + pad2(mo) + "-" + pad2(day);
      var isSun = isSundayIso(iso);
      for (var wIdx = 0; wIdx < workers.length; wIdx++) {
        var w = workers[wIdx];
        var seed = (day * 7 + wIdx * 13) % 10;
        var hc = isSun ? 0 : 8;
        var leaveCode = "";
        if (!isSun && day === 11 && w.maNV === "600007") {
          hc = 0;
          leaveCode = "PP";
        }
        var tc = 0;
        var tuGio = "";
        var denGio = "";
        var noiDung = "";
        if (isSun && (wIdx < 6 || seed >= 4)) {
          tc = 8;
          tuGio = "07:30";
          denGio = "16:30";
          noiDung = sampleReasons[(day + wIdx) % sampleReasons.length];
        } else if (!isSun && !leaveCode && (wIdx < 4 || seed >= 5)) {
          tc = (seed % 2 === 0) ? 2 : 3;
          tuGio = "16:30";
          denGio = tc === 2 ? "18:30" : "19:30";
          noiDung = sampleReasons[(day + wIdx) % sampleReasons.length];
        }

        if (hc > 0 || tc > 0 || leaveCode) {
          entries.push({
            maNV: w.maNV,
            ngayIso: iso,
            ca: w.maNV === "600395" && isSun ? "CA2A" : "CA1",
            gioHC: hc,
            gioTC: tc,
            leaveCode: leaveCode,
            tuGio: tuGio,
            denGio: denGio,
            duAn: "Dự án VT-2026",
            costCenter: "KV-01",
            noiDung: noiDung,
            caDem: w.maNV === "600395" && isSun,
            handkey: leaveCode ? "" : (isSun ? "07:18 | 16:34" : (tc > 0 ? "07:12 | " + denGio : "07:15 | 16:33")),
            ghiChu: noiDung
          });
        }
      }
    }

    for (var sDay = 1; sDay <= maxDay; sDay++) {
      var sIso = y + "-" + pad2(mo) + "-" + pad2(sDay);
      var sSun = isSundayIso(sIso);
      for (var sIdx = 0; sIdx < staff.length; sIdx++) {
        var st = staff[sIdx];
        var sSeed = (sDay * 5 + sIdx * 11) % 9;
        var sTc = sSun ? (sIdx % 2 === 0 ? 8 : 0) : (sSeed >= 5 ? (sSeed === 8 ? 6 : 2) : 0);
        var sLv = (!sSun && sDay === 12 && sIdx === 1) ? "PP" : "";
        if (sTc > 0 || sLv) {
          entries.push({
            maNV: st.maNV, ngayIso: sIso, ca: "VP", gioHC: 0, gioTC: sTc, leaveCode: sLv,
            tuGio: sSun ? "07:30" : "17:00", denGio: sSun ? "16:30" : (sTc >= 4 ? "21:00" : "19:00"),
            duAn: "Kho Vận VT", costCenter: "VP-01", noiDung: "Xử lý chứng từ xuất nhập kho & đối chiếu SAP",
            caDem: false, handkey: "", ghiChu: "Tăng ca văn phòng"
          });
        }
      }
    }

    return { users: users, workers: workers, staff: staff, entries: entries };
  }

  function loadDemoDb() {
    try {
      var raw = global.sessionStorage.getItem(DEMO_DB_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    var db = buildDefaultDemoDb();
    saveDemoDb(db);
    return db;
  }

  function saveDemoDb(db) {
    try { global.sessionStorage.setItem(DEMO_DB_KEY, JSON.stringify(db)); } catch (_) {}
  }

  function handleDemoCall(action, args) {
    var db = loadDemoDb();
    var findUser = function (code) {
      return db.users.find(function (u) { return u.maNV === String(code || "").trim(); }) || null;
    };

    if (action === "ping") {
      return { service: "Demo Mode — Khối Công nhân", version: "demo-v2.1-fast" };
    }

    if (action === "clearServerCache") {
      return { cleared: true };
    }

    if (action === "getMobileBootstrap") {
      var bCode = String(args[0] || "600022");
      var bMonth = args[1] || currentMonthKey();
      var bProfile = handleDemoCall("getWorkerProfile", [bCode]);
      var effScope = args[2] || (bProfile.role === "office" ? "staff" : "worker");
      var isMgr = bProfile.role === "admin" || bProfile.role === "quanly" || bProfile.role === "leader";
      return {
        scope: effScope,
        profile: Object.assign({}, bProfile, { scope: effScope }),
        workers: isMgr ? (effScope === "staff" ? (db.staff || []).slice() : db.workers.slice()) : [],
        defaultMonth: bMonth,
        history: handleDemoCall("getWorkerHistory", [bCode, bMonth, effScope])
      };
    }

    if (action === "adminGetConsoleData") {
      var cMonth = args[1] || currentMonthKey();
      var cScope = args[2] === "staff" ? "staff" : "worker";
      var bcSet = {};
      db.workers.forEach(function (w) { bcSet[w.maNV] = true; });
      var staffSet = {};
      (db.staff || []).forEach(function (s) { staffSet[s.maNV] = true; });
      var counts = { total: db.users.length, admin: 0, quanly: 0, leader: 0, worker: 0, office: 0 };
      var uList = db.users.map(function (u, i) {
        if (counts[u.role] !== undefined) counts[u.role]++;
        return Object.assign({ rowIndex: i + 2, inHR: true, inBC: Boolean(bcSet[u.maNV]), inStaffSheet: Boolean(staffSet[u.maNV]) }, u);
      });
      var allowedMap = cScope === "staff" ? staffSet : bcSet;
      var mEntries = db.entries
        .filter(function (e) { return allowedMap[e.maNV] && e.ngayIso.indexOf(cMonth) === 0 && (e.gioHC > 0 || e.gioTC > 0 || e.leaveCode); })
        .map(function (e) {
          var u = findUser(e.maNV) || { hoTen: e.maNV };
          return {
            maNV: e.maNV, hoTen: u.hoTen, ngayIso: e.ngayIso, ngayDisplay: formatDisplayDate(e.ngayIso),
            thu: getWeekdayVi(e.ngayIso), ca: e.ca || (cScope === "staff" ? "VP" : "CA1"), gioHC: e.gioHC, gioTC: e.gioTC,
            leaveCode: e.leaveCode || "", duAn: e.duAn || "", tuGio: e.tuGio || "", denGio: e.denGio || "",
            ghiChu: e.noiDung || e.ghiChu || "", handkey: e.handkey || ""
          };
        })
        .sort(function (a, b) { return a.ngayIso < b.ngayIso ? 1 : -1; });
      return { version: "demo-v2.3-dual", scope: cScope, month: cMonth, counts: counts, users: uList, workers: db.workers, staffRoster: db.staff || [], entries: mEntries };
    }

    if (action === "adminLookupHrByCode") {
      return findUser(args[1]);
    }

    if (action === "adminCreateUser") {
      var pCreate = args[1] || {};
      var cCode = String(pCreate.maNV || "").trim();
      if (!cCode || !pCreate.hoTen) throw new Error("Thiếu Mã NV hoặc Họ tên.");
      if (findUser(cCode)) throw new Error("Mã NV " + cCode + " đã tồn tại!");
      var rMap = { admin: ["admin", "Quản trị viên"], quanly: ["quanly", "Quản lý"], leader: ["leader", "Tổ trưởng"], worker: ["1", "Công nhân"], office: ["0", "Nhân viên văn phòng"] };
      var rInfo = rMap[pCreate.role] || rMap.worker;
      var newU = {
        maNV: cCode, hoTen: String(pCreate.hoTen).trim(), role: pCreate.role || "worker",
        rawRole: rInfo[0], roleLabel: rInfo[1], xuongPhong: "PHÒNG KHO", boPhan: "KHO",
        toNhom: "KHO", viTri: "Công nhân", trangThai: "Đang làm việc"
      };
      db.users.push(newU);
      saveDemoDb(db);
      return { maNV: cCode, hoTen: newU.hoTen, role: newU.role, message: "[DEMO] Đã cấp tài khoản " + cCode + " (" + newU.hoTen + ") → " + rInfo[1] };
    }

    if (action === "adminUpdateUser") {
      var pUp = args[1] || {};
      var uTarget = findUser(pUp.oldMaNV || pUp.maNV);
      if (!uTarget) throw new Error("Không tìm thấy tài khoản.");
      var rMap2 = { admin: ["admin", "Quản trị viên"], quanly: ["quanly", "Quản lý"], leader: ["leader", "Tổ trưởng"], worker: ["1", "Công nhân"], office: ["0", "Nhân viên văn phòng"] };
      var rInfo2 = rMap2[pUp.role] || rMap2.worker;
      uTarget.maNV = String(pUp.maNV || uTarget.maNV).trim();
      uTarget.hoTen = String(pUp.hoTen || uTarget.hoTen).trim();
      uTarget.role = pUp.role || uTarget.role;
      uTarget.rawRole = rInfo2[0];
      uTarget.roleLabel = rInfo2[1];
      saveDemoDb(db);
      return { maNV: uTarget.maNV, message: "[DEMO] Đã cập nhật " + uTarget.maNV + " → " + rInfo2[1] };
    }

    if (action === "adminDeleteUser") {
      var dCode = String(args[1] || "").trim();
      if (dCode === String(args[0] || "").trim()) throw new Error("Không thể tự xóa tài khoản Admin đang đăng nhập!");
      db.users = db.users.filter(function (u) { return u.maNV !== dCode; });
      saveDemoDb(db);
      return { maNV: dCode, message: "[DEMO] Đã xóa tài khoản " + dCode + "." };
    }

    if (action === "adminAddWorkerToBC") {
      var addCode = String(args[1] || "").trim();
      if (db.workers.some(function (w) { return w.maNV === addCode; })) throw new Error("Công nhân " + addCode + " đã có trong BC CONG NHAN!");
      var uFound = findUser(addCode) || { maNV: addCode, hoTen: "Công nhân " + addCode, xuongPhong: "PHÒNG KHO", boPhan: "KHO", toNhom: "KHO", viTri: "Công nhân", trangThai: "Đang làm việc", role: "worker", roleLabel: "Công nhân" };
      db.workers.push(uFound);
      saveDemoDb(db);
      return { maNV: addCode, message: "[DEMO] Đã thêm " + addCode + " vào BC CONG NHAN." };
    }

    if (action === "adminRemoveWorkerFromBC") {
      var remCode = String(args[1] || "").trim();
      db.workers = db.workers.filter(function (w) { return w.maNV !== remCode; });
      saveDemoDb(db);
      return { maNV: remCode, message: "[DEMO] Đã gỡ " + remCode + " khỏi BC CONG NHAN." };
    }

    if (action === "adminUpdateAttendanceRow") {
      var pAtt = args[1] || {};
      var defaultCa = pAtt.scope === "staff" ? "VP" : "CA1";
      var ex = db.entries.find(function (e) { return e.maNV === String(pAtt.maNV) && e.ngayIso === pAtt.ngay; });
      if (ex) {
        ex.ca = pAtt.ca || defaultCa; ex.gioHC = parseFloat(pAtt.gioHC) || 0; ex.gioTC = parseFloat(pAtt.gioTC) || 0;
        ex.leaveCode = pAtt.leaveCode || ""; ex.duAn = pAtt.duAn || ""; ex.noiDung = pAtt.ghiChu || ""; ex.ghiChu = pAtt.ghiChu || "";
      } else {
        db.entries.push({
          maNV: String(pAtt.maNV), ngayIso: pAtt.ngay, ca: pAtt.ca || defaultCa,
          gioHC: parseFloat(pAtt.gioHC) || 0, gioTC: parseFloat(pAtt.gioTC) || 0,
          leaveCode: pAtt.leaveCode || "", duAn: pAtt.duAn || "", noiDung: pAtt.ghiChu || "", ghiChu: pAtt.ghiChu || ""
        });
      }
      saveDemoDb(db);
      return { message: "[DEMO] Đã cập nhật ngày công " + formatDisplayDate(pAtt.ngay) + " cho mã " + pAtt.maNV + "." };
    }

    if (action === "adminDeleteAttendanceRow") {
      var delCode = String(args[1] || "").trim();
      var delDate = String(args[2] || "").trim();
      db.entries = db.entries.filter(function (e) { return !(e.maNV === delCode && e.ngayIso === delDate); });
      saveDemoDb(db);
      return { message: "[DEMO] Đã xóa dữ liệu công ngày " + formatDisplayDate(delDate) + " của mã " + delCode + "." };
    }

    if (action === "adminRolloverMonth") {
      var rp = args[1] || {};
      var rMonth = String(rp.targetMonth || "").trim();
      if (!/^\d{4}-\d{2}$/.test(rMonth)) throw new Error("Tháng đích không hợp lệ (YYYY-MM).");
      var wSet = {};
      db.workers.forEach(function (w) { wSet[w.maNV] = true; });
      var sSet = {};
      (db.staff || []).forEach(function (s) { sSet[s.maNV] = true; });
      var beforeCount = db.entries.length;
      db.entries = db.entries.filter(function (e) {
        if (rp.resetWorker !== false && wSet[e.maNV]) return false;
        if (rp.resetStaff !== false && sSet[e.maNV]) return false;
        return true;
      });
      db.demoMonth = rMonth;
      saveDemoDb(db);
      return {
        ok: true,
        targetMonth: rMonth,
        monthLabel: rMonth.slice(5, 7) + "/" + rMonth.slice(0, 4),
        message: "[DEMO] Đã chuyển kỳ công sang Tháng " + rMonth.slice(5, 7) + "/" + rMonth.slice(0, 4) + " và xóa " + (beforeCount - db.entries.length) + " bản ghi cũ (giữ 100% công thức)."
      };
    }

    if (action === "getPcBootstrap") {
      var pMonth = args[0] || currentMonthKey();
      var pScope = args[1] || "worker";
      return {
        scope: pScope,
        dashboard: handleDemoCall("getDashboardData", [pMonth, pScope]),
        matrix: handleDemoCall("getMonthlyMatrix", [pMonth, pScope])
      };
    }

    if (action === "loginUser") {
      var code = String(args[0] || "").trim();
      var u = findUser(code);
      if (!u) return { ok: false, error: "not_found", message: "Mã nhân viên không tồn tại! (Demo: 601679 Admin, 103476 Quản lý, 600022 Tổ trưởng, 600007 Công nhân, 600860 Nhân viên VP)" };
      return Object.assign({ ok: true, scope: u.role === "office" ? "staff" : "worker" }, u);
    }

    if (action === "getWorkerDirectory") {
      return args[0] === "staff" ? (db.staff || []).slice() : db.workers.slice();
    }

    if (action === "getWorkerProfile") {
      var p = findUser(args[0]) || db.workers[0];
      return Object.assign({}, p, {
        todayIso: todayIso(),
        todayFingerprint: { checkIn: "07:14", checkOut: "16:35", cacLuotQuet: "07:14 | 11:32 | 12:55 | 16:35" }
      });
    }

    if (action === "submitAttendance") {
      var payload = args[0] || {};
      var codes = Array.isArray(payload.maNVs) ? payload.maNVs : [payload.maNV];
      var iso = payload.ngay || todayIso();
      codes.forEach(function (c) {
        var existing = db.entries.find(function (e) { return e.maNV === c && e.ngayIso === iso; });
        var parsedHours = parseFloat(payload.soGioCong);
        var defaultHours = Number.isFinite(parsedHours) ? parsedHours : 8;
        var effectiveLeave = payload.leaveCode === "CLEAR" ? "" : (payload.leaveCode || "");
        var hc = payload.scope === "staff" ? 0 : (effectiveLeave && effectiveLeave !== "P" ? 0 : defaultHours);
        if (existing) {
          existing.ca = payload.ca || (payload.scope === "staff" ? "VP" : "CA1");
          existing.gioHC = hc;
          existing.leaveCode = effectiveLeave;
          if (payload.duAn) existing.duAn = payload.duAn;
          if (payload.ghiChu) existing.ghiChu = payload.ghiChu;
        } else {
          db.entries.push({
            maNV: c,
            ngayIso: iso,
            ca: payload.ca || (payload.scope === "staff" ? "VP" : "CA1"),
            gioHC: hc,
            gioTC: 0,
            leaveCode: effectiveLeave,
            tuGio: "",
            denGio: "",
            duAn: payload.duAn || "Chung",
            costCenter: "Chung",
            noiDung: "",
            caDem: Boolean(payload.pcCaDem),
            handkey: payload.scope === "staff" ? "" : "07:15 | 16:32",
            ghiChu: payload.ghiChu || ""
          });
        }
      });
      saveDemoDb(db);
      return { updated: codes.length, ngay: formatDisplayDate(iso), message: "[DEMO] Đã lưu chấm công cho " + codes.length + " công nhân ngày " + formatDisplayDate(iso) + "." };
    }

    if (action === "submitOvertime") {
      var ot = args[0] || {};
      var otCodes = Array.isArray(ot.maNVs) ? ot.maNVs : [ot.maNV];
      var otIso = ot.ngay || todayIso();
      var hrs = ot.soGioTC ? parseFloat(ot.soGioTC) : calcHours(ot.tuGio || "16:30", ot.denGio || "18:30", isSundayIso(otIso));
      otCodes.forEach(function (c) {
        var existing = db.entries.find(function (e) { return e.maNV === c && e.ngayIso === otIso; });
        if (existing) {
          existing.ca = ot.ca || "CA1";
          existing.gioTC = hrs;
          existing.tuGio = ot.tuGio || "16:30";
          existing.denGio = ot.denGio || "18:30";
          existing.duAn = ot.duAn || "Chung";
          existing.costCenter = ot.costCenter || "Chung";
          existing.noiDung = ot.noiDung || "";
          existing.ghiChu = ot.noiDung || "";
          existing.caDem = Boolean(ot.caDem);
        } else {
          db.entries.push({
            maNV: c,
            ngayIso: otIso,
            ca: ot.ca || "CA1",
            gioHC: isSundayIso(otIso) ? 0 : 8,
            gioTC: hrs,
            leaveCode: "",
            tuGio: ot.tuGio || "16:30",
            denGio: ot.denGio || "18:30",
            duAn: ot.duAn || "Chung",
            costCenter: ot.costCenter || "Chung",
            noiDung: ot.noiDung || "",
            caDem: Boolean(ot.caDem),
            handkey: "07:14 | " + (ot.denGio || "18:30"),
            ghiChu: ot.noiDung || ""
          });
        }
      });
      saveDemoDb(db);
      return { updated: otCodes.length, soGioTC: hrs, ngay: formatDisplayDate(otIso), message: "[DEMO] Đã đăng ký tăng ca " + hrs + "h cho " + otCodes.length + " công nhân." };
    }

    if (action === "getWorkerHistory") {
      var hCode = String(args[0] || "");
      var hMonth = args[1] || currentMonthKey();
      var hScope = args[2] || "";
      var items = db.entries
        .filter(function (e) { return e.maNV === hCode && e.ngayIso.indexOf(hMonth) === 0; })
        .sort(function (a, b) { return a.ngayIso < b.ngayIso ? 1 : -1; })
        .map(function (e) {
          return {
            ngayIso: e.ngayIso,
            ngay: formatDisplayDate(e.ngayIso),
            thu: getWeekdayVi(e.ngayIso),
            isSunday: isSundayIso(e.ngayIso),
            ca: e.ca,
            gioHC: e.gioHC,
            gioTC: e.gioTC,
            leaveCode: e.leaveCode,
            leaveLabel: LEAVE_LABELS[e.leaveCode] || "",
            tuGio: e.tuGio,
            denGio: e.denGio,
            duAn: e.duAn,
            noiDung: e.noiDung || e.ghiChu,
            handkey: e.handkey
          };
        });
      var sumHC = 0, sumTC = 0, sumThuong = 0, sumCN = 0, sumLeaveDays = 0;
      items.forEach(function (it) {
        sumHC += it.gioHC;
        sumTC += it.gioTC;
        if (it.leaveCode === "P") sumLeaveDays += 0.5;
        else if (it.leaveCode) sumLeaveDays += 1;
        if (it.isSunday) sumCN += it.gioTC; else sumThuong += it.gioTC;
      });
      return {
        month: hMonth,
        tongGioHC: round2(sumHC),
        tongNgayCong: hScope === "staff" ? round2(sumLeaveDays) : round2(sumHC / 8),
        tongGioTC: round2(sumTC),
        tongTCThuong: round2(sumThuong),
        tongTCCN: round2(sumCN),
        items: items
      };
    }

    if (action === "getDashboardData") {
      var dScope = args[1] || "worker";
      var rosterList = dScope === "staff" ? (db.staff || []) : db.workers;
      var allowed = {};
      rosterList.forEach(function (w) { allowed[w.maNV] = true; });
      var tIso = todayIso();
      var logs = [];
      var latestIso = "";
      db.entries.forEach(function (e) {
        if (!allowed[e.maNV]) return;
        var u2 = findUser(e.maNV) || { hoTen: e.maNV, toNhom: "KHO" };
        if (e.ngayIso > latestIso) latestIso = e.ngayIso;
        if (e.gioHC > 0 || e.leaveCode) {
          logs.push({
            ngayIso: e.ngayIso, ngay: formatDisplayDate(e.ngayIso), maNV: e.maNV, hoTen: u2.hoTen,
            loai: e.leaveCode ? "Nghỉ phép" : "Chấm Công",
            chiTiet: e.leaveCode ? e.leaveCode : (e.ca + " • " + e.gioHC + "h"),
            ghiChu: e.handkey ? ("Vân tay: " + e.handkey) : (e.ghiChu || u2.toNhom)
          });
        }
        if (e.gioTC > 0) {
          logs.push({
            ngayIso: e.ngayIso, ngay: formatDisplayDate(e.ngayIso), maNV: e.maNV, hoTen: u2.hoTen,
            loai: "Tăng Ca",
            chiTiet: (e.tuGio && e.denGio) ? (e.tuGio + "–" + e.denGio + " (" + e.gioTC + "h)") : (e.ca + " • +" + e.gioTC + "h"),
            ghiChu: e.noiDung || "Tăng ca"
          });
        }
      });
      logs.sort(function (a, b) { return a.ngayIso < b.ngayIso ? 1 : -1; });
      var todayCC = logs.filter(function (l) { return l.ngayIso === tIso && l.loai !== "Tăng Ca"; }).length;
      var todayTC = logs.filter(function (l) { return l.ngayIso === tIso && l.loai === "Tăng Ca"; }).length;
      var latestCC = logs.filter(function (l) { return l.ngayIso === latestIso && l.loai !== "Tăng Ca"; }).length;
      var latestTC = logs.filter(function (l) { return l.ngayIso === latestIso && l.loai === "Tăng Ca"; }).length;
      return {
        scope: dScope, defaultMonth: currentMonthKey(),
        stats: {
          todayIso: tIso, todayCC: todayCC, todayTC: todayTC,
          latestDateDisplay: formatDisplayDate(latestIso), latestCC: latestCC, latestTC: latestTC,
          totalWorkers: rosterList.length, activeWorkers: rosterList.length
        },
        workers: rosterList, logs: logs
      };
    }

    if (action === "getMonthlyMatrix") {
      var mKey = args[0] || currentMonthKey();
      var mScope = args[1] || "worker";
      var mRoster = mScope === "staff" ? (db.staff || []) : db.workers;
      var mp = mKey.split("-");
      var yr = Number(mp[0]);
      var moNum = Number(mp[1]);
      var dim = new Date(yr, moNum, 0).getDate();
      var emps = mRoster.map(function (w) {
        var obj = {
          maNV: w.maNV, hoTen: w.hoTen, xuongPhong: w.xuongPhong, boPhan: w.boPhan,
          toNhom: w.toNhom, viTri: w.viTri, trangThai: w.trangThai,
          days: {}, tongGioHC: 0, tongNgayCong: 0, tongTCThuong: 0, tongTCCN: 0,
          tongGioTC: 0, gioPhep: 0, gioKhongLuong: 0, congCom: 0, otDetails: []
        };
        db.entries.forEach(function (e) {
          if (e.maNV !== w.maNV || e.ngayIso.indexOf(mKey) !== 0) return;
          var dNum = String(parseInt(e.ngayIso.slice(8, 10), 10));
          obj.days[dNum] = {
            hc: e.gioHC, tc: e.gioTC, leave: e.leaveCode, ca: e.ca,
            handkey: e.handkey, reason: e.noiDung || e.ghiChu, tuGio: e.tuGio, denGio: e.denGio
          };
          obj.tongGioHC = round2(obj.tongGioHC + e.gioHC);
          if (e.gioHC >= 5.5 || (isSundayIso(e.ngayIso) && e.gioTC >= 5.5)) obj.congCom++;
          if (e.leaveCode === "PP") obj.gioPhep += 8;
          if (e.leaveCode === "P") obj.gioPhep += 4;
          if (e.gioTC > 0) {
            obj.tongGioTC = round2(obj.tongGioTC + e.gioTC);
            if (isSundayIso(e.ngayIso)) obj.tongTCCN = round2(obj.tongTCCN + e.gioTC);
            else obj.tongTCThuong = round2(obj.tongTCThuong + e.gioTC);
            obj.otDetails.push({
              ngay: formatDisplayDate(e.ngayIso), ngayIso: e.ngayIso,
              thu: getWeekdayVi(e.ngayIso), isSunday: isSundayIso(e.ngayIso),
              ca: e.ca, tuGio: e.tuGio, denGio: e.denGio, soGio: e.gioTC,
              noiDung: e.noiDung || "Tăng ca"
            });
          }
        });
        obj.tongNgayCong = mScope === "staff" ? round2(Math.max(0, 26 - obj.gioPhep / 8)) : round2(obj.tongGioHC / 8);
        return obj;
      });
      return {
        scope: mScope, month: mKey, year: yr, monthNum: moNum, daysInMonth: dim,
        summary: {
          tongNgayCong: round2(emps.reduce(function (s, x) { return s + x.tongNgayCong; }, 0)),
          tongGioTC: round2(emps.reduce(function (s, x) { return s + x.tongGioTC; }, 0)),
          soNvCoCong: emps.filter(function (x) { return x.tongGioHC > 0 || x.tongGioTC > 0 || x.gioPhep > 0; }).length,
          soNvTren40h: emps.filter(function (x) { return x.tongGioTC >= 40; }).length
        },
        employees: emps
      };
    }

    if (action === "getDailyOTForm") {
      var dIso = args[0] || todayIso();
      var mode = args[1] || "all";
      var reqCode = args[2] || "";
      // Gộp chung cả Công nhân & Nhân viên VP thành 1 phiếu 15 cột duy nhất
      var rows = db.entries
        .filter(function (e) {
          if (e.ngayIso !== dIso || e.gioTC <= 0) return false;
          if (mode === "single" && e.maNV !== reqCode) return false;
          return true;
        })
        .map(function (e) {
          var u3 = findUser(e.maNV) || { hoTen: e.maNV, role: "worker" };
          var isSt = u3.role === "office" || e.ca === "VP";
          return {
            logRowIndex: 0, rowScope: isSt ? "staff" : "worker", maNV: e.maNV, hoTen: u3.hoTen, project: e.duAn || "Chung",
            costCenter: e.costCenter || "Chung", ngayIso: dIso, ngay: formatDisplayDate(dIso),
            ca: e.ca || (isSt ? "VP" : "CA1"), propFrom: e.tuGio || (isSt ? "17:00" : "16:30"), propTo: e.denGio || (isSt ? "19:00" : "18:30"),
            actFrom: e.tuGio || (isSt ? "17:00" : "16:30"), actTo: e.denGio || (isSt ? "19:00" : "18:30"),
            totalHours: e.gioTC, nightShift: Boolean(e.caDem), reason: e.noiDung || "Tăng ca sản xuất"
          };
        });
      return { ngayIso: dIso, ngay: formatDisplayDate(dIso), rows: rows };
    }

    if (action === "saveDailyOTAdjustments") {
      var adjDate = args[0] || todayIso();
      var adjRows = Array.isArray(args[1]) ? args[1] : [];
      adjRows.forEach(function (r) {
        var exAdj = db.entries.find(function (e) { return e.maNV === String(r.maNV) && e.ngayIso === (r.ngayIso || adjDate); });
        if (exAdj) {
          exAdj.duAn = r.project || exAdj.duAn;
          exAdj.costCenter = r.costCenter || exAdj.costCenter;
          exAdj.tuGio = r.actFrom || exAdj.tuGio;
          exAdj.denGio = r.actTo || exAdj.denGio;
          exAdj.gioTC = parseFloat(r.totalHours) || 0;
          exAdj.caDem = Boolean(r.nightShift);
          exAdj.noiDung = r.reason || "";
          exAdj.ghiChu = r.reason || "";
        }
      });
      saveDemoDb(db);
      return { updated: adjRows.length };
    }

    if (action === "savePersonalOTAdjustments") {
      var pAdjCode = String(args[0] || "");
      var pAdjRows = Array.isArray(args[2]) ? args[2] : [];
      pAdjRows.forEach(function (r) {
        var exP = db.entries.find(function (e) { return e.maNV === pAdjCode && e.ngayIso === r.ngayIso; });
        if (exP) {
          exP.tuGio = r.tuGio || exP.tuGio;
          exP.denGio = r.denGio || exP.denGio;
          exP.gioTC = round2((parseFloat(r.gioThuong) || 0) + (parseFloat(r.gioCN) || 0));
          exP.noiDung = r.noiDung || "";
          exP.ghiChu = r.noiDung || "";
        }
      });
      saveDemoDb(db);
      return { updated: pAdjRows.length };
    }

    if (action === "getPersonalOTForm") {
      var empCode = String(args[0] || "600022");
      var pMonth = args[1] || currentMonthKey();
      var hist = handleDemoCall("getWorkerHistory", [empCode, pMonth]);
      var emp = findUser(empCode) || db.workers[0];
      var pRows = hist.items.slice().reverse().filter(function (x) { return x.gioTC > 0; }).map(function (it) {
        return {
          ngayIso: it.ngayIso, ngay: it.ngay, thu: it.thu, isSunday: it.isSunday, ca: it.ca,
          noiDung: it.noiDung || "Tăng ca sản xuất", tuGio: it.tuGio || "16:30", denGio: it.denGio || "18:30",
          gioThuong: it.isSunday ? 0 : it.gioTC, gioCN: it.isSunday ? it.gioTC : 0
        };
      });
      return { month: pMonth, monthNum: pMonth.slice(5, 7), year: pMonth.slice(0, 4), employee: emp, rows: pRows };
    }

    if (action === "getOver40Report") {
      var gMonth = args[0] || currentMonthKey();
      var minH = args[1] !== undefined ? parseFloat(args[1]) : 40;
      var mat = handleDemoCall("getMonthlyMatrix", [gMonth, args[2] || "worker"]);
      var list = mat.employees
        .filter(function (e) { return minH > 0 ? e.tongGioTC >= minH : e.tongGioTC > 0; })
        .map(function (e) {
          return {
            maNV: e.maNV, hoTen: e.hoTen, viTri: e.viTri, boPhan: e.xuongPhong,
            lyDo: "Đáp ứng tiến độ xuất nhập hàng và hỗ trợ chuyền sản xuất",
            gioThuong: e.tongTCThuong, gioCN: e.tongTCCN, tongGio: e.tongGioTC
          };
        })
        .sort(function (a, b) { return b.tongGio - a.tongGio; });
      return { month: gMonth, monthNum: gMonth.slice(5, 7), year: gMonth.slice(0, 4), minHours: minH, rows: list };
    }

    throw new Error("[DEMO] Chưa hỗ trợ action: " + action);
  }

  // --------------------------------------------------------------------------
  // 4. API CLIENT + CLIENT-SIDE STALE-WHILE-REVALIDATE CACHE (0ms INSTANT LOAD)
  // --------------------------------------------------------------------------
  var CACHE_PREFIX = "dd_worker_swr_v21_";
  var WRITE_ACTIONS = {
    submitAttendance: true,
    submitOvertime: true,
    saveDailyOTAdjustments: true,
    savePersonalOTAdjustments: true,
    clearServerCache: true,
    adminCreateUser: true,
    adminUpdateUser: true,
    adminDeleteUser: true,
    adminAddWorkerToBC: true,
    adminRemoveWorkerFromBC: true,
    adminUpdateAttendanceRow: true,
    adminDeleteAttendanceRow: true,
    adminRolloverMonth: true
  };

  function getCached(key, maxAgeMs) {
    try {
      var raw = global.localStorage.getItem(CACHE_PREFIX + key);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || !parsed.ts) return null;
      if (maxAgeMs && (Date.now() - parsed.ts) > maxAgeMs) return null;
      return parsed.data;
    } catch (_) {
      return null;
    }
  }

  function setCached(key, data) {
    try {
      global.localStorage.setItem(CACHE_PREFIX + key, JSON.stringify({ ts: Date.now(), data: data }));
    } catch (_) {}
  }

  function invalidateCache() {
    try {
      var toRemove = [];
      for (var i = 0; i < global.localStorage.length; i++) {
        var k = global.localStorage.key(i);
        if (k && k.indexOf(CACHE_PREFIX) === 0) toRemove.push(k);
      }
      toRemove.forEach(function (k) { global.localStorage.removeItem(k); });
    } catch (_) {}
  }

  function callApi(action) {
    var args = Array.prototype.slice.call(arguments, 1);

    if (WRITE_ACTIONS[action]) {
      invalidateCache();
    }

    if (isDemoMode()) {
      return new Promise(function (resolve, reject) {
        setTimeout(function () {
          try {
            resolve(handleDemoCall(action, args));
          } catch (err) {
            reject(err);
          }
        }, 80);
      });
    }

    var cfg = getConfig();
    if (!cfg.GAS_API_URL || cfg.GAS_API_URL.indexOf("http") !== 0) {
      return Promise.reject(new Error(
        "Chưa cấu hình link Web App GAS_API_URL trong tệp js/config.js. Hãy triển khai apps-script/Mã.gs hoặc mở ?demo=1 để xem thử."
      ));
    }

    var controller = typeof AbortController === "function" ? new AbortController() : null;
    var timeoutId = controller ? setTimeout(function () { controller.abort(); }, 45000) : null;

    var fetchOpts = {
      method: "POST",
      redirect: "follow",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action: action, args: args })
    };
    if (controller) fetchOpts.signal = controller.signal;

    return fetch(cfg.GAS_API_URL, fetchOpts)
      .then(function (response) {
        if (timeoutId) clearTimeout(timeoutId);
        return response.text().then(function (text) {
          return { ok: response.ok, status: response.status, text: text };
        });
      })
      .then(function (res) {
        var parsed;
        try {
          parsed = JSON.parse(res.text);
        } catch (_) {
          throw new Error(
            "Máy chủ Apps Script chưa trả về JSON hợp lệ. Hãy kiểm tra đã triển khai phiên bản mới nhất của apps-script/Mã.gs với quyền 'Bất kỳ ai (Anyone)'."
          );
        }
        if (!parsed || parsed.ok !== true) {
          throw new Error((parsed && parsed.error) || "Máy chủ Apps Script trả về lỗi.");
        }
        return parsed.data;
      })
      .catch(function (err) {
        if (timeoutId) clearTimeout(timeoutId);
        if (err && err.name === "AbortError") {
          throw new Error("Kết nối máy chủ quá thời gian chờ (45 giây). Vui lòng thử lại.");
        }
        var msg = (err && err.message) ? err.message : String(err);
        if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) {
          throw new Error("Không thể kết nối tới Google Apps Script API. Kiểm tra mạng, link GAS_API_URL và quyền triển khai 'Bất kỳ ai'.");
        }
        throw err instanceof Error ? err : new Error(msg);
      });
  }

  function fetchSWR(cacheKey, action, args, onData, opts) {
    var options = opts || {};
    var fullKey = (isDemoMode() ? "demo_" : "live_") + cacheKey;
    var hit = !options.force ? getCached(fullKey, options.maxAgeMs || 3600000) : null;

    if (hit !== null && typeof onData === "function") {
      try { onData(hit, { fromCache: true }); } catch (_) {}
    }

    var callArgs = [action].concat(args || []);
    return callApi.apply(null, callArgs).then(function (fresh) {
      setCached(fullKey, fresh);
      if (typeof onData === "function") onData(fresh, { fromCache: false });
      return fresh;
    });
  }

  function fitPrintToSinglePage(el, orientation) {
    if (!el) return 1;
    var isLand = orientation === "landscape";
    var targetW = isLand ? 1077 : 733;  // A4 printable width at 96dpi
    var safeH = isLand ? 675 : 975;     // Conservative 1-page printable height (accounts for browser header/footer)
    var prevStyle = el.getAttribute("style");
    el.style.cssText =
      "display:block !important;position:fixed !important;left:-99999px !important;top:0 !important;" +
      "width:" + targetW + "px !important;visibility:hidden !important;zoom:1 !important;" +
      'font-family:"Times New Roman",Times,serif !important;';
    var actualH = el.scrollHeight || 0;
    if (prevStyle === null) el.removeAttribute("style");
    else el.setAttribute("style", prevStyle);
    if (!actualH || actualH <= safeH) return 1;
    return Math.max(0.35, Math.floor((safeH / actualH) * 1000) / 1000);
  }

  global.AppUtils = {
    pad2: pad2,
    todayIso: todayIso,
    currentMonthKey: currentMonthKey,
    formatDisplayDate: formatDisplayDate,
    getWeekdayVi: getWeekdayVi,
    isSundayIso: isSundayIso,
    calcHours: calcHours,
    escHtml: escHtml,
    round2: round2,
    formatHours: formatHours,
    initials: initials,
    downloadCsv: downloadCsv,
    fitPrintToSinglePage: fitPrintToSinglePage,
    SHIFT_LABELS: SHIFT_LABELS,
    LEAVE_LABELS: LEAVE_LABELS
  };

  global.AppAuth = {
    getConfig: getConfig,
    isDemoMode: isDemoMode,
    saveSession: saveSession,
    getSession: getSession,
    clearSession: clearSession,
    goToPage: goToPage,
    logout: logout,
    requireMobileSession: requireMobileSession,
    requireAdminSession: requirePcSession,
    requirePcSession: requirePcSession,
    requireSuperAdminSession: requireSuperAdminSession
  };

  global.AppApi = {
    call: callApi,
    fetchSWR: fetchSWR,
    getCached: getCached,
    setCached: setCached,
    invalidateCache: invalidateCache
  };
})(window);
