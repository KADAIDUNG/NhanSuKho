/**
 * ============================================================================
 * CỔNG QUẢN LÝ CÔNG & TĂNG CA — KHỐI CÔNG NHÂN (ĐẠI DŨNG VŨNG TÀU)
 * Backend Google Apps Script (Web App API v2.6 — QA Hardened)
 * ============================================================================
 * Tối ưu tốc độ & độ chính xác:
 * - CacheService (ScriptCache) cho User Sheet, HR nhóm công nhân, và dữ liệu tháng
 *   (tự động xóa cache ngay lập tức khi có ghi dữ liệu mới).
 * - Không quét 22.767 dòng VAN TAY (dùng cột Handkey có sẵn + TextFinder cho 1 ô hôm nay).
 * - Không đọc ~1.600 dòng trống #N/A ở NHAP CONG & ~970 dòng trống ở BC CONG NHAN.
 * - Gộp API Bootstrap: getMobileBootstrap & getPcBootstrap (1 request lấy đủ dữ liệu).
 * - Gom ghi dữ liệu bằng batch setValues() thay vì nhiều lệnh setValue() lẻ.
 * - [v2.6] Fix lỗi lệch 7 phút (17:30 -> 17:23) do Date năm 1899 + LMT Asia/Ho_Chi_Minh
 *   bằng cách đọc getDisplayValues() cho cột giờ và dùng cố định GMT+7.
 * - [v2.6] Fix trộn dữ liệu Công nhân / Nhân viên VP trên phiếu 15 cột từ NHAP LIỆU.
 * - [v2.6] Fix giữ đúng giờ đề nghị (propFrom/propTo) tách biệt giờ thực tế (actFrom/actTo).
 * - [v2.6] Fix calcHoursFromTimes trả 24h khi giờ bắt đầu == giờ kết thúc.
 * ============================================================================
 */

var CONFIG = {
  VERSION: "full-4sheets-v2.9-sunday-lunch-15",
  TZ: "GMT+7",
  USER_SS_ID: "1GYvJQu8Y4yeRFcPSrsO3g0q3dklBTdioLnlxfjfoaxY",
  USER_SHEET_GID: 0,
  WORKER_SS_ID: "1npqWvxziAVYe08SSJ_W6sfAW3aXbjYYQ6l0vFtgPwXY",
  STAFF_SS_ID: "17xyy-zizqOSrUPRibAESimbZM5RlhLVql6mmbKic3mk",
  OT_LOG_SS_ID: "1_VlDTuHgBzQhaIWAQJp5OodqHwpPUpSIUtZu4K41hzA",
  GIDS: {
    DU_LIEU_NHAN_SU: 368014278,
    VAN_TAY: 1638228305,
    NHAP_CONG: 1267308794,
    BC_CONG_NHAN: 1091352082,
    STAFF_TANG_CA: 638945693,
    STAFF_NGHI_PHEP: 802947051,
    OT_NHAP_LIEU: 514599121
  },
  SHEETS: {
    DU_LIEU_NHAN_SU: "DU LIEU NHAN SU",
    VAN_TAY: "VAN TAY",
    NHAP_CONG: "NHAP CONG",
    BC_CONG_NHAN: "BC CONG NHAN",
    STAFF_TANG_CA: "TANG CA",
    STAFF_NGHI_PHEP: "NGHI PHEP-KL",
    OT_NHAP_LIEU: "NHAP LIỆU"
  },
  CACHE_TTL_STATIC: 600,
  CACHE_TTL_DATA: 180
};

var NC_COL = {
  NGAY_SO: 1,       // A (formula)
  THANG_SO: 2,      // B (formula)
  MA_NV: 4,         // D (input - số)
  HO_TEN: 6,        // F (formula)
  XUONG: 7,         // G (formula)
  BO_PHAN: 8,       // H (formula)
  TO_NHOM: 9,       // I (formula)
  VI_TRI: 10,       // J (formula)
  NGAY_LAM: 17,     // Q (input - Date)
  THU: 18,          // R (formula)
  DU_AN: 19,        // S (input)
  CA1_HC: 21,       // U (input)
  CA1_TC: 22,       // V (input)
  CA2A_HC: 23,      // W (input)
  CA2A_TC: 24,      // X (input)
  CA2B_HC: 25,      // Y (input)
  CA2B_TC: 26,      // Z (input)
  CA3_HC: 27,       // AA (input)
  CA3_TC: 28,       // AB (input)
  TONG_HC: 29,      // AC (formula)
  TONG_TC: 30,      // AD (formula)
  PHEP_NAM: 31,     // AE (input: 4 = P, 8 = PP)
  NGHI_OM: 32,      // AF (input)
  KHONG_LUONG: 33,  // AG (input)
  KHONG_LY_DO: 34,  // AH (input)
  NGHI_LE: 35,      // AI (input)
  CHE_DO: 36,       // AJ (input)
  THAI_SAN: 37,     // AK (input)
  HANDKEY: 40,      // AN (formula)
  PC_CA_DEM: 42,    // AP (input)
  PC_DEN_0H: 43,    // AQ (input)
  PC_NGOAI_TROI: 44,// AR (input)
  GHI_CHU: 45       // AS (input)
};

var SHIFT_INDEX = {
  CA1:  { hcOff: 0, tcOff: 1, hc: NC_COL.CA1_HC,  tc: NC_COL.CA1_TC },
  CA2A: { hcOff: 2, tcOff: 3, hc: NC_COL.CA2A_HC, tc: NC_COL.CA2A_TC },
  CA2B: { hcOff: 4, tcOff: 5, hc: NC_COL.CA2B_HC, tc: NC_COL.CA2B_TC },
  CA3:  { hcOff: 6, tcOff: 7, hc: NC_COL.CA3_HC,  tc: NC_COL.CA3_TC }
};

var LEAVE_MAP = {
  PP:  { off: 0, col: NC_COL.PHEP_NAM,    hours: 8, label: "Phép năm cả ngày (PP)" },
  P:   { off: 0, col: NC_COL.PHEP_NAM,    hours: 4, label: "Phép năm nửa ngày (P)" },
  OM:  { off: 1, col: NC_COL.NGHI_OM,     hours: 8, label: "Nghỉ ốm" },
  KL:  { off: 2, col: NC_COL.KHONG_LUONG, hours: 8, label: "Nghỉ không lương (KL)" },
  KLD: { off: 3, col: NC_COL.KHONG_LY_DO, hours: 8, label: "Nghỉ không lý do" },
  NL:  { off: 4, col: NC_COL.NGHI_LE,     hours: 8, label: "Nghỉ lễ (NL)" },
  CD:  { off: 5, col: NC_COL.CHE_DO,      hours: 8, label: "Nghỉ chế độ" },
  TS:  { off: 6, col: NC_COL.THAI_SAN,    hours: 8, label: "Nghỉ thai sản" }
};

var LOG_TC_HEADERS = [
  "ID", "Thời gian ghi", "Ngày", "Mã NV", "Họ tên",
  "Xưởng / Phòng", "Tổ nhóm", "Vị trí", "Ca",
  "Từ giờ", "Đến giờ", "Số giờ TC", "Dự án", "Cost Center",
  "Nội dung công việc", "Ca đêm", "Người gửi", "Trạng thái"
];

// ============================================================================
// 1. WEB APP ENTRYPOINTS (doGet / doPost)
// ============================================================================

function doGet(e) {
  var action = (e && e.parameter && e.parameter.action) ? String(e.parameter.action) : "ping";
  if (action === "ping") {
    return jsonResponse({
      ok: true,
      service: "Dai Dung Worker Portal API",
      version: CONFIG.VERSION,
      timestamp: Utilities.formatDate(new Date(), CONFIG.TZ, "yyyy-MM-dd HH:mm:ss")
    });
  }
  return jsonResponse({ ok: false, error: "Vui lòng gửi yêu cầu POST tới endpoint API này." });
}

function doPost(e) {
  try {
    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : "{}";
    var payload = JSON.parse(raw);
    var action = String(payload.action || "").trim();
    var args = Array.isArray(payload.args) ? payload.args : [];

    var handlers = {
      ping: function () {
        return {
          service: "Dai Dung Worker Portal API",
          version: CONFIG.VERSION,
          timestamp: Utilities.formatDate(new Date(), CONFIG.TZ, "yyyy-MM-dd HH:mm:ss")
        };
      },
      clearServerCache: clearServerCache,
      loginUser: loginUser,
      getMobileBootstrap: getMobileBootstrap,
      getPcBootstrap: getPcBootstrap,
      getWorkerDirectory: getWorkerDirectory,
      getWorkerProfile: getWorkerProfile,
      submitAttendance: submitAttendance,
      submitOvertime: submitOvertime,
      getWorkerHistory: getWorkerHistory,
      getDashboardData: getDashboardData,
      getMonthlyMatrix: getMonthlyMatrix,
      getDailyOTForm: getDailyOTForm,
      saveDailyOTAdjustments: saveDailyOTAdjustments,
      getPersonalOTForm: getPersonalOTForm,
      savePersonalOTAdjustments: savePersonalOTAdjustments,
      getOver40Report: getOver40Report,
      adminGetConsoleData: adminGetConsoleData,
      adminLookupHrByCode: adminLookupHrByCode,
      adminCreateUser: adminCreateUser,
      adminUpdateUser: adminUpdateUser,
      adminDeleteUser: adminDeleteUser,
      adminAddWorkerToBC: adminAddWorkerToBC,
      adminRemoveWorkerFromBC: adminRemoveWorkerFromBC,
      adminUpdateAttendanceRow: adminUpdateAttendanceRow,
      adminDeleteAttendanceRow: adminDeleteAttendanceRow,
      adminRolloverMonth: adminRolloverMonth
    };

    if (!handlers[action]) {
      return jsonResponse({ ok: false, error: "Hành động không hợp lệ: " + action });
    }

    var result = handlers[action].apply(null, args);
    return jsonResponse({ ok: true, data: result });
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: (err && err.message) ? err.message : String(err)
    });
  }
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// ============================================================================
// 2. SERVER CACHE (CacheService — giới hạn 100KB/key, tự nén an toàn)
// ============================================================================

function cacheGetJson(key) {
  try {
    var raw = CacheService.getScriptCache().get(key);
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

function cachePutJson(key, data, ttlSec) {
  try {
    var str = JSON.stringify(data);
    if (str.length < 95000) {
      CacheService.getScriptCache().put(key, str, ttlSec || CONFIG.CACHE_TTL_DATA);
    }
  } catch (_) {}
}

function invalidateDataCache() {
  try {
    CacheService.getScriptCache().removeAll([
      "v21_nc_records",
      "v21_log_tc",
      "v23_staff_data",
      "v23_staff_log"
    ]);
  } catch (_) {}
}

function clearServerCache() {
  try {
    CacheService.getScriptCache().removeAll([
      "v21_users",
      "v21_roster_hr",
      "v21_nc_records",
      "v21_log_tc",
      "v23_staff_data",
      "v23_staff_log"
    ]);
  } catch (_) {}
  return { cleared: true };
}

// ============================================================================
// 3. SHEET HELPERS & DATE UTILITIES
// ============================================================================

var _userSS = null;
var _workerSS = null;
var _staffSS = null;
var _otLogSS = null;

function openUserSS() {
  if (!_userSS) _userSS = SpreadsheetApp.openById(CONFIG.USER_SS_ID);
  return _userSS;
}

function openWorkerSS() {
  if (!_workerSS) _workerSS = SpreadsheetApp.openById(CONFIG.WORKER_SS_ID);
  return _workerSS;
}

function openStaffSS() {
  if (!_staffSS) _staffSS = SpreadsheetApp.openById(CONFIG.STAFF_SS_ID);
  return _staffSS;
}

function openOtLogSS() {
  if (!_otLogSS) _otLogSS = SpreadsheetApp.openById(CONFIG.OT_LOG_SS_ID);
  return _otLogSS;
}

function getOtNhapLieuSheet() {
  var ss = openOtLogSS();
  var sh = getSheetSafe(ss, CONFIG.GIDS.OT_NHAP_LIEU, CONFIG.SHEETS.OT_NHAP_LIEU);
  if (!sh) throw new Error("Không tìm thấy tab 'NHAP LIỆU' (gid=514599121) trong Sheet Tăng ca & Lý do.");
  return sh;
}

function getSheetSafe(ss, gid, name) {
  if (name) {
    var byName = ss.getSheetByName(name);
    if (byName) return byName;
  }
  if (gid !== null && gid !== undefined) {
    var sheets = ss.getSheets();
    for (var i = 0; i < sheets.length; i++) {
      if (sheets[i].getSheetId() == gid) return sheets[i];
    }
  }
  return null;
}

function cleanCode(val) {
  if (val === null || val === undefined) return "";
  return String(val).trim().replace(/\.0+$/, "");
}

function toNumberCode(code) {
  var s = cleanCode(code);
  return /^\d+$/.test(s) ? Number(s) : s;
}

function parseNumber(val) {
  if (typeof val === "number") return isNaN(val) ? 0 : val;
  var s = String(val || "").trim();
  if (!s || s === "-" || s === "#N/A" || s === "#REF!") return 0;
  s = s.replace(/\s+/g, "").replace(/,/g, ".");
  var n = parseFloat(s);
  return isNaN(n) ? 0 : n;
}

function roundHalfHour(hours) {
  var n = parseNumber(hours);
  return Math.round(n * 2) / 2;
}

function round2(val) {
  return Math.round((parseNumber(val) + Number.EPSILON) * 100) / 100;
}

function pad2(n) {
  return (n < 10 ? "0" : "") + n;
}

function parseDateValue(val) {
  if (!val && val !== 0) return null;
  if (Object.prototype.toString.call(val) === "[object Date]" && !isNaN(val.getTime())) {
    return new Date(val.getFullYear(), val.getMonth(), val.getDate());
  }
  if (typeof val === "number" && val > 20000) {
    var ms = Math.round((val - 25569) * 86400 * 1000);
    var d = new Date(ms);
    return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  }
  var s = String(val).trim();
  if (!s) return null;

  var iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) return new Date(parseInt(iso[1], 10), parseInt(iso[2], 10) - 1, parseInt(iso[3], 10));
  var dmy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (dmy) return new Date(parseInt(dmy[3], 10), parseInt(dmy[2], 10) - 1, parseInt(dmy[1], 10));
  return null;
}

function toIsoDate(dateObj) {
  var d = parseDateValue(dateObj);
  if (!d) return "";
  return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
}

function toDisplayDate(dateObj) {
  var d = parseDateValue(dateObj);
  if (!d) return "";
  return pad2(d.getDate()) + "/" + pad2(d.getMonth() + 1) + "/" + d.getFullYear();
}

function getWeekdayVi(dateObj) {
  var d = parseDateValue(dateObj);
  if (!d) return "";
  return ["Chủ Nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"][d.getDay()];
}

function parseMonthParam(monthStr) {
  var s = String(monthStr || "").trim();
  var m = s.match(/^(\d{4})-(\d{1,2})$/);
  if (m) {
    return { year: parseInt(m[1], 10), month: parseInt(m[2], 10), key: m[1] + "-" + pad2(parseInt(m[2], 10)) };
  }
  var now = new Date();
  var y = now.getFullYear();
  var mo = now.getMonth() + 1;
  return { year: y, month: mo, key: y + "-" + pad2(mo) };
}

function calcHoursFromTimes(startStr, endStr, isSunday) {
  var sm = String(startStr || "").trim().match(/^(\d{1,2}):(\d{2})$/);
  var em = String(endStr || "").trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!sm || !em) return 0;

  var startMin = parseInt(sm[1], 10) * 60 + parseInt(sm[2], 10);
  var endMin = parseInt(em[1], 10) * 60 + parseInt(em[2], 10);
  if (endMin === startMin) return 0;
  if (endMin < startMin) endMin += 24 * 60;
  var diffHours = (endMin - startMin) / 60;
  if (startMin <= 11 * 60 + 30 && endMin >= 13 * 60) {
    diffHours = Math.max(0, diffHours - (isSunday ? 1.5 : 1));
  }
  return roundHalfHour(diffHours);
}

// ============================================================================
// 4. CACHED READERS (Users, Roster+HR, NHAP CONG, NHAP LIỆU)
// ============================================================================

function normalizeRole(rawRole) {
  var r = String(rawRole === null || rawRole === undefined ? "" : rawRole).trim().toLowerCase();
  if (r === "admin") return { role: "admin", rawRole: "admin", group: "admin", label: "Quản trị viên" };
  if (r === "quanly" || r === "quản lý" || r === "quan ly" || r === "manager" || r === "ql") {
    return { role: "quanly", rawRole: "quanly", group: "manager", label: "Quản lý" };
  }
  if (r === "leader") return { role: "leader", rawRole: "leader", group: "worker", label: "Tổ trưởng" };
  if (r === "1" || r === "worker" || r === "congnhan") {
    return { role: "worker", rawRole: "1", group: "worker", label: "Công nhân" };
  }
  if (r === "0" || r === "office" || r === "vanphong") {
    return { role: "office", rawRole: "0", group: "office", label: "Nhân viên văn phòng" };
  }
  return { role: "worker", rawRole: r || "1", group: "worker", label: "Công nhân" };
}

function assertSuperAdmin(actorMaNV) {
  var code = cleanCode(actorMaNV);
  if (!code) throw new Error("Thiếu thông tin xác thực Quản trị viên (admin).");
  var userMap = getUsersCached();
  var actor = userMap[code];
  if (!actor || actor.role !== "admin") {
    throw new Error("Từ chối truy cập: Chức năng này chỉ dành riêng cho tài khoản quyền Admin!");
  }
  return actor;
}

function getUsersCached() {
  var cached = cacheGetJson("v21_users");
  if (cached) return cached;

  var ss = openUserSS();
  var sheet = getSheetSafe(ss, CONFIG.USER_SHEET_GID, "Trang tính1") || ss.getSheets()[0];
  var lastRow = Math.min(sheet.getLastRow(), 500);
  var map = {};

  if (lastRow >= 2) {
    var values = sheet.getRange(2, 1, lastRow - 1, 3).getDisplayValues();
    for (var i = 0; i < values.length; i++) {
      var code = cleanCode(values[i][0]);
      if (!code) continue;
      var info = normalizeRole(values[i][2]);
      map[code] = {
        maNV: code,
        hoTen: String(values[i][1] || "").trim(),
        role: info.role,
        rawRole: info.rawRole,
        roleLabel: info.label,
        group: info.group
      };
    }
  }

  cachePutJson("v21_users", map, CONFIG.CACHE_TTL_STATIC);
  return map;
}

/**
 * Đọc danh sách Công nhân từ BC CONG NHAN (dừng sớm ngay khi hết dữ liệu,
 * không đọc ~970 dòng #N/A!) và chỉ lấy HR của đúng các mã liên quan từ
 * DU LIEU NHAN SU rồi cache 10 phút (~3KB JSON).
 */
function getRosterAndHrCached() {
  var cached = cacheGetJson("v21_roster_hr");
  if (cached) return cached;

  var userMap = getUsersCached();
  var workerSS = openWorkerSS();

  // 1. Đọc BC CONG NHAN tối đa 150 dòng (dừng khi gặp 12 dòng trống liên tiếp)
  var shBC = getSheetSafe(workerSS, CONFIG.GIDS.BC_CONG_NHAN, CONFIG.SHEETS.BC_CONG_NHAN);
  var bcRows = [];
  var bcMonth = "";
  var neededCodes = {};
  Object.keys(userMap).forEach(function (c) { neededCodes[c] = true; });

  if (shBC) {
    var k8Date = parseDateValue(shBC.getRange("K8").getValue());
    if (k8Date) bcMonth = toIsoDate(k8Date).substring(0, 7);
    var maxRead = Math.min(Math.max(shBC.getLastRow() - 16, 1), 150);
    var rows = shBC.getRange(17, 1, maxRead, 10).getDisplayValues();
    var currentSection = "";
    var emptyStreak = 0;
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var stt = String(r[0] || "").trim();
      var code = cleanCode(r[1]);
      var name = String(r[2] || "").trim();

      if (!code && stt && isNaN(Number(stt))) {
        currentSection = stt;
        emptyStreak = 0;
        continue;
      }
      if (!code || name === "#N/A") {
        emptyStreak++;
        if (emptyStreak >= 12) break;
        continue;
      }
      emptyStreak = 0;
      neededCodes[code] = true;
      bcRows.push({
        maNV: code,
        hoTen: name,
        xuongPhong: String(r[3] || "").trim(),
        boPhan: String(r[4] || "").trim() || currentSection,
        toNhom: String(r[5] || "").trim() || currentSection,
        viTri: String(r[6] || "").trim(),
        ngayVao: String(r[7] || "").trim(),
        ngayChinhThuc: String(r[8] || "").trim(),
        loaiHopDong: String(r[9] || "").trim() || "Chính thức"
      });
    }
  }

  // 2. Chỉ trích lọc các mã liên quan từ DU LIEU NHAN SU (cache gọn ~3KB thay vì 2.056 dòng!)
  var hrMap = {};
  var shHR = getSheetSafe(workerSS, CONFIG.GIDS.DU_LIEU_NHAN_SU, CONFIG.SHEETS.DU_LIEU_NHAN_SU);
  if (shHR && shHR.getLastRow() >= 6) {
    var hrRows = shHR.getRange(6, 2, shHR.getLastRow() - 5, 25).getValues(); // B..Z
    for (var h = 0; h < hrRows.length; h++) {
      var row = hrRows[h];
      var codeH = cleanCode(row[0] || row[1]);
      if (!codeH || !neededCodes[codeH]) continue;
      hrMap[codeH] = {
        maNV: codeH,
        hoTen: String(row[2] || "").trim(),
        xuongPhong: String(row[7] || "").trim(),
        boPhan: String(row[8] || "").trim(),
        nhomLaoDong: String(row[9] || "").trim(),
        toNhom: String(row[11] || "").trim(),
        chucDanh: String(row[16] || "").trim(),
        viTri: String(row[17] || "").trim(),
        ngayVao: toDisplayDate(row[19]),
        ngayChinhThuc: toDisplayDate(row[21]),
        trangThai: String(row[23] || "Đang làm việc").trim(),
        ngayNghiViec: toDisplayDate(row[24])
      };
    }
  }

  // 3. Hợp nhất danh sách công nhân
  var roster = [];
  var seen = {};
  for (var b = 0; b < bcRows.length; b++) {
    var br = bcRows[b];
    if (seen[br.maNV]) continue;
    seen[br.maNV] = true;
    var hr = hrMap[br.maNV] || {};
    var usr = userMap[br.maNV] || {};
    roster.push({
      maNV: br.maNV,
      hoTen: br.hoTen || hr.hoTen || usr.hoTen || br.maNV,
      xuongPhong: br.xuongPhong || hr.xuongPhong || "PHÒNG KHO",
      boPhan: br.boPhan || hr.boPhan || "KHO",
      toNhom: br.toNhom || hr.toNhom || "KHO",
      viTri: br.viTri || hr.viTri || "Công nhân",
      chucDanh: hr.chucDanh || (usr.role === "leader" ? "Tổ trưởng" : "Tổ viên"),
      ngayVao: hr.ngayVao || toDisplayDate(br.ngayVao),
      ngayChinhThuc: hr.ngayChinhThuc || toDisplayDate(br.ngayChinhThuc),
      loaiHopDong: br.loaiHopDong,
      trangThai: hr.trangThai || "Đang làm việc",
      role: usr.role || "worker",
      roleLabel: usr.roleLabel || "Công nhân"
    });
  }

  Object.keys(userMap).forEach(function (uCode) {
    var uObj = userMap[uCode];
    if (seen[uCode] || (uObj.role !== "worker" && uObj.role !== "leader")) return;
    seen[uCode] = true;
    var hr2 = hrMap[uCode] || {};
    roster.push({
      maNV: uCode,
      hoTen: hr2.hoTen || uObj.hoTen || uCode,
      xuongPhong: hr2.xuongPhong || "PHÒNG KHO",
      boPhan: hr2.boPhan || hr2.toNhom || "KHO",
      toNhom: hr2.toNhom || "KHO",
      viTri: hr2.viTri || "Công nhân",
      chucDanh: hr2.chucDanh || (uObj.role === "leader" ? "Tổ trưởng" : "Tổ viên"),
      ngayVao: hr2.ngayVao || "",
      ngayChinhThuc: hr2.ngayChinhThuc || "",
      loaiHopDong: "Chính thức",
      trangThai: hr2.trangThai || "Đang làm việc",
      role: uObj.role,
      roleLabel: uObj.roleLabel
    });
  });

  var bundle = { roster: roster, hrMap: hrMap, bcMonth: bcMonth };
  cachePutJson("v21_roster_hr", bundle, CONFIG.CACHE_TTL_STATIC);
  return bundle;
}

/**
 * Tìm dòng cuối thực sự có Mã NV trong NHAP CONG (tránh đọc ~1.600 dòng mẫu #N/A).
 */
function findLastPopulatedNhapCongRow(sh) {
  var maxR = sh.getLastRow();
  if (maxR < 5) return 4;
  var colD = sh.getRange(5, NC_COL.MA_NV, maxR - 4, 1).getValues();
  for (var i = colD.length - 1; i >= 0; i--) {
    if (cleanCode(colD[i][0]) !== "") return i + 5;
  }
  return 4;
}

function detectShiftFromRow(row) {
  if (parseNumber(row[NC_COL.CA1_HC - 1]) > 0 || parseNumber(row[NC_COL.CA1_TC - 1]) > 0) return "CA1";
  if (parseNumber(row[NC_COL.CA2A_HC - 1]) > 0 || parseNumber(row[NC_COL.CA2A_TC - 1]) > 0) return "CA2A";
  if (parseNumber(row[NC_COL.CA2B_HC - 1]) > 0 || parseNumber(row[NC_COL.CA2B_TC - 1]) > 0) return "CA2B";
  if (parseNumber(row[NC_COL.CA3_HC - 1]) > 0 || parseNumber(row[NC_COL.CA3_TC - 1]) > 0) return "CA3";
  return "CA1";
}

function detectLeaveFromRow(row) {
  var phep = parseNumber(row[NC_COL.PHEP_NAM - 1]);
  if (phep >= 8) return "PP";
  if (phep >= 4) return "P";
  if (parseNumber(row[NC_COL.NGHI_LE - 1]) > 0) return "NL";
  if (parseNumber(row[NC_COL.KHONG_LUONG - 1]) > 0) return "KL";
  if (parseNumber(row[NC_COL.KHONG_LY_DO - 1]) > 0) return "KLD";
  if (parseNumber(row[NC_COL.NGHI_OM - 1]) > 0) return "OM";
  if (parseNumber(row[NC_COL.CHE_DO - 1]) > 0) return "CD";
  if (parseNumber(row[NC_COL.THAI_SAN - 1]) > 0) return "TS";
  return "";
}

function getAllNhapCongCached() {
  var cached = cacheGetJson("v21_nc_records");
  if (cached) return cached;

  var workerSS = openWorkerSS();
  var sh = getSheetSafe(workerSS, CONFIG.GIDS.NHAP_CONG, CONFIG.SHEETS.NHAP_CONG);
  if (!sh) return [];

  var lastPopRow = findLastPopulatedNhapCongRow(sh);
  if (lastPopRow < 5) return [];

  var numCols = Math.min(sh.getLastColumn(), 45);
  var values = sh.getRange(5, 1, lastPopRow - 4, numCols).getValues();
  var records = [];

  for (var i = 0; i < values.length; i++) {
    var row = values[i];
    var maNV = cleanCode(row[NC_COL.MA_NV - 1]);
    if (!maNV) continue;

    var dateObj = parseDateValue(row[NC_COL.NGAY_LAM - 1]);
    if (!dateObj) continue;

    var hc = round2(
      parseNumber(row[NC_COL.CA1_HC - 1]) +
      parseNumber(row[NC_COL.CA2A_HC - 1]) +
      parseNumber(row[NC_COL.CA2B_HC - 1]) +
      parseNumber(row[NC_COL.CA3_HC - 1])
    );
    var tc = round2(
      parseNumber(row[NC_COL.CA1_TC - 1]) +
      parseNumber(row[NC_COL.CA2A_TC - 1]) +
      parseNumber(row[NC_COL.CA2B_TC - 1]) +
      parseNumber(row[NC_COL.CA3_TC - 1])
    );
    var lv = detectLeaveFromRow(row);
    var hk = String(row[NC_COL.HANDKEY - 1] || "").trim();

    if (hc <= 0 && tc <= 0 && !lv && !hk) continue;

    var iso = toIsoDate(dateObj);
    records.push({
      m: maNV,
      n: String(row[NC_COL.HO_TEN - 1] || "").trim(),
      d: iso,
      day: dateObj.getDate(),
      sun: dateObj.getDay() === 0 ? 1 : 0,
      ca: detectShiftFromRow(row),
      hc: hc,
      tc: tc,
      lv: lv,
      pj: String(row[NC_COL.DU_AN - 1] || "").trim(),
      hk: hk,
      nt: String(row[NC_COL.GHI_CHU - 1] || "").trim()
    });
  }

  cachePutJson("v21_nc_records", records, CONFIG.CACHE_TTL_DATA);
  return records;
}

/**
 * Chuẩn hóa giá trị giờ thành "HH:mm".
 * [FIX v2.6] Dùng Utilities.formatDate(..., CONFIG.TZ, "HH:mm") với GMT+7 cố định
 * (hoặc ưu tiên chuỗi từ getDisplayValues()) để triệt tiêu hoàn toàn lỗi lệch 6p40s (17:30 -> 17:23)
 * của mốc thời gian năm 1899 trong múi giờ lịch sử Asia/Ho_Chi_Minh!
 */
function formatTimeCell(val) {
  if (val === null || val === undefined || val === "") return "";
  if (Object.prototype.toString.call(val) === "[object Date]" && !isNaN(val.getTime())) {
    return Utilities.formatDate(val, CONFIG.TZ, "HH:mm");
  }
  if (typeof val === "number" && val >= 0 && val < 2) {
    var totalMin = Math.round((val % 1) * 24 * 60);
    return pad2(Math.floor(totalMin / 60) % 24) + ":" + pad2(totalMin % 60);
  }
  var s = String(val).trim();
  // Hỗ trợ cả "17:30", "17:30:00", "5:30 PM", "05:30 CH"
  var ampm = s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM|SA|CH)$/i);
  if (ampm) {
    var hh = parseInt(ampm[1], 10);
    var mm = ampm[2];
    var suf = ampm[3].toUpperCase();
    if ((suf === "PM" || suf === "CH") && hh < 12) hh += 12;
    if ((suf === "AM" || suf === "SA") && hh === 12) hh = 0;
    return pad2(hh) + ":" + mm;
  }
  var m = s.match(/(\d{1,2}):(\d{2})/);
  return m ? (pad2(parseInt(m[1], 10)) + ":" + m[2]) : s;
}

function findLastPopulatedOtRow(sh) {
  var maxR = sh.getLastRow();
  if (maxR < 2) return 1;
  var colC = sh.getRange(2, 3, maxR - 1, 1).getValues();
  for (var i = colC.length - 1; i >= 0; i--) {
    if (cleanCode(colC[i][0]) !== "") return i + 2;
  }
  return 1;
}

function findFirstEmptyOtRow(sh) {
  var maxR = Math.max(sh.getLastRow(), 2);
  var colC = sh.getRange(2, 3, maxR - 1, 1).getValues();
  for (var i = 0; i < colC.length; i++) {
    if (cleanCode(colC[i][0]) === "") return i + 2;
  }
  return maxR + 1;
}

function generateOrReuseOtSpCode(sh, targetDateIso) {
  var fallbackPrefix = "KH" + String(targetDateIso || "2026-12").slice(2, 4) + "/" + String(targetDateIso || "2026-12").slice(5, 7) + "-";
  var lastPop = findLastPopulatedOtRow(sh);
  if (lastPop < 2) return fallbackPrefix + "001";
  var vals = sh.getRange(2, 1, lastPop - 1, 2).getValues();
  var maxNum = 0;
  var prefix = fallbackPrefix;

  for (var i = 0; i < vals.length; i++) {
    var sp = String(vals[i][0] || "").trim();
    var dIso = toIsoDate(vals[i][1]);
    if (sp.indexOf("KH") === 0) {
      if (dIso === targetDateIso) return sp;
      var match = sp.match(/^(.*[^\d])(\d+)$/);
      if (match) {
        prefix = match[1];
        var num = parseInt(match[2], 10);
        if (num > maxNum) maxNum = num;
      }
    }
  }
  var nextNum = String(maxNum + 1);
  while (nextNum.length < 3) nextNum = "0" + nextNum;
  return prefix + nextNum;
}

/**
 * Đọc nhật ký Tăng ca & Lý do chính thức từ Sheet NHAP LIỆU (gid=514599121).
 * Cột A..L: [SP đề nghị, Ngày tháng, Msnv, Họ và tên, MÃ CT, TÊN CT, From ĐN, To ĐN, From TT, To TT, Nội dung, Số giờ]
 */
function getAllLogTangCaCached() {
  var cached = cacheGetJson("v21_log_tc");
  if (cached) return cached;

  var sh = getOtNhapLieuSheet();
  var lastPop = findLastPopulatedOtRow(sh);
  if (lastPop < 2) return [];

  // Chỉ giữ tối đa 600 dòng mới nhất để vừa nhẹ cache (<95KB) vừa đủ tra cứu nhiều tháng gần nhất
  var startRow = Math.max(2, lastPop - 599);
  var numRows = lastPop - startRow + 1;
  var vals = sh.getRange(startRow, 1, numRows, 12).getValues();
  // [FIX v2.6] Đọc nguyên chuỗi hiển thị cho 4 cột giờ (G..J) để tránh lỗi Date 1899 lệch 7 phút (17:30 -> 17:23)!
  var timeDisp = sh.getRange(startRow, 7, numRows, 4).getDisplayValues();
  var list = [];

  for (var i = 0; i < vals.length; i++) {
    var r = vals[i];
    var td = timeDisp[i];
    var maNV = cleanCode(r[2]);
    var iso = toIsoDate(r[1]);
    if (!maNV || !iso) continue;

    var propFrom = formatTimeCell(td[0] || r[6]);
    var propTo = formatTimeCell(td[1] || r[7]);
    var actFrom = formatTimeCell(td[2] || r[8]) || propFrom;
    var actTo = formatTimeCell(td[3] || r[9]) || propTo;

    var hrs = parseNumber(r[11]);
    var rowDateObj = parseDateValue(r[1]);
    var isSunRow = rowDateObj ? (rowDateObj.getDay() === 0) : false;
    if (hrs <= 0 && actFrom && actTo) hrs = calcHoursFromTimes(actFrom, actTo, isSunRow);

    var rawName = String(r[3] || "").trim();
    if (/^#(N\/A|ERROR!|REF!|VALUE!|NAME\?)$/i.test(rawName)) rawName = "";

    list.push({
      ri: startRow + i,
      sp: String(r[0] || "").trim(),
      d: iso,
      m: maNV,
      n: rawName,
      ca: "CA1",
      ps: propFrom || actFrom,
      pe: propTo || actTo,
      s: actFrom,
      e: actTo,
      h: round2(hrs),
      pj: String(r[4] || "Chung").trim() || "Chung",
      cc: String(r[5] || "Chung").trim() || "Chung",
      rs: String(r[10] || "").trim(),
      ns: 0
    });
  }

  cachePutJson("v21_log_tc", list, CONFIG.CACHE_TTL_DATA);
  return list;
}

function getStaffLogCached() {
  return getAllLogTangCaCached();
}

function appendOrUpdateOtNhapLieuRows(dateObj, items) {
  if (!items || !items.length) return;
  var sh = getOtNhapLieuSheet();
  var iso = toIsoDate(dateObj);
  var spCode = generateOrReuseOtSpCode(sh, iso);

  // Tìm xem đã có dòng (maNV + ngày) trong NHAP LIỆU chưa để cập nhật thay vì trùng lặp
  var lastPop = findLastPopulatedOtRow(sh);
  var existingRowMap = {};
  if (lastPop >= 2) {
    var bc = sh.getRange(2, 2, lastPop - 1, 2).getValues();
    for (var k = 0; k < bc.length; k++) {
      var rIso = toIsoDate(bc[k][0]);
      var rCode = cleanCode(bc[k][1]);
      if (rIso === iso && rCode) existingRowMap[rCode] = k + 2;
    }
  }

  // [FIX v2.7] Luôn ghi nối tiếp sau dòng cuối có dữ liệu (lastPop + 1) thay vì findFirstEmptyOtRow()
  // để TUYỆT ĐỐI không ghi lọt vào dòng trống cũ giữa bảng hoặc ghi đè mất dữ liệu dòng liền kề!
  var nextEmpty = Math.max(2, lastPop + 1);
  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    var code = cleanCode(it.maNV);
    if (!code) continue;

    var targetRow = existingRowMap[code] || 0;
    if (!targetRow && it.logRowIndex && Number(it.logRowIndex) >= 2 && Number(it.logRowIndex) <= sh.getMaxRows()) {
      var candCode = cleanCode(sh.getRange(Number(it.logRowIndex), 3).getValue());
      if (!candCode || candCode === code) targetRow = Number(it.logRowIndex);
    }
    if (!targetRow) targetRow = nextEmpty++;

    // Đảm bảo Sheet còn đủ dòng trống trước khi ghi (tránh lỗi out of bounds)
    if (targetRow > sh.getMaxRows()) {
      sh.insertRowsAfter(sh.getMaxRows(), targetRow - sh.getMaxRows() + 20);
    }

    var propFrom = formatTimeCell(it.propFrom || it.tuGio || "16:30");
    var propTo = formatTimeCell(it.propTo || it.denGio || "18:30");
    var actFrom = formatTimeCell(it.actFrom || it.tuGio || propFrom);
    var actTo = formatTimeCell(it.actTo || it.denGio || propTo);
    var hrs = parseNumber(it.soGioTC);

    // Chỉ ghi A..K (11 cột) để bảo toàn 100% công thức cột L (=(H-G)*24) trên các dòng mẫu!
    // Nếu cột D đang có công thức VLOOKUP, giữ nguyên cột D.
    var dFormula = sh.getRange(targetRow, 4).getFormula();
    var lFormula = sh.getRange(targetRow, 12).getFormula();
    sh.getRange(targetRow, 1, 1, 3).setValues([[spCode, dateObj, toNumberCode(code)]]);
    // [FIX v2.6] Ép định dạng cột B (Ngày tháng) theo chuẩn tháng trước ngày sau (MM/dd/yyyy) đồng nhất với các dòng cũ
    sh.getRange(targetRow, 2).setNumberFormat("MM/dd/yyyy");
    if (!dFormula) {
      sh.getRange(targetRow, 4).setValue(it.hoTen || code);
    }
    sh.getRange(targetRow, 5, 1, 7).setValues([[
      it.duAn || "Chung",
      it.costCenter || "Chung",
      propFrom,
      propTo,
      actFrom,
      actTo,
      it.noiDung || ""
    ]]);
    // Đảm bảo hiển thị chuẩn 24h HH:mm trên Sheet để getDisplayValues() luôn nhất quán
    sh.getRange(targetRow, 7, 1, 4).setNumberFormat("HH:mm");
    if (!lFormula) {
      sh.getRange(targetRow, 12).setValue(hrs);
    }
    existingRowMap[code] = targetRow;
  }
}

function clearOtNhapLieuRow(code, dateIso) {
  try {
    var sh = getOtNhapLieuSheet();
    var lastPop = findLastPopulatedOtRow(sh);
    if (lastPop < 2) return;
    var bc = sh.getRange(2, 2, lastPop - 1, 2).getValues();
    for (var i = 0; i < bc.length; i++) {
      if (toIsoDate(bc[i][0]) === dateIso && cleanCode(bc[i][1]) === code) {
        var rIdx = i + 2;
        sh.getRange(rIdx, 1, 1, 3).clearContent();
        if (!sh.getRange(rIdx, 4).getFormula()) sh.getRange(rIdx, 4).clearContent();
        sh.getRange(rIdx, 5, 1, 7).clearContent();
        if (!sh.getRange(rIdx, 12).getFormula()) sh.getRange(rIdx, 12).clearContent();
      }
    }
  } catch (_) {}
}

/**
 * Tra nhanh 1 dòng vân tay hôm nay bằng TextFinder (~30ms thay vì đọc 22.767 dòng!).
 */
function lookupTodayFingerprintFast(maNV) {
  try {
    var workerSS = openWorkerSS();
    var sh = getSheetSafe(workerSS, CONFIG.GIDS.VAN_TAY, CONFIG.SHEETS.VAN_TAY);
    if (!sh) return null;
    var key = cleanCode(maNV) + "_" + (new Date().getDate());
    var found = sh.getRange("A:A").createTextFinder(key).matchEntireCell(true).findNext();
    if (!found) return null;
    var r = sh.getRange(found.getRow(), 1, 1, 12).getDisplayValues()[0];
    return {
      key: key,
      checkIn: String(r[7] || "").trim(),
      checkOut: String(r[8] || "").trim(),
      cacLuotQuet: String(r[11] || "").trim()
    };
  } catch (_) {
    return null;
  }
}

// ============================================================================
// 5. AUTH & BOOTSTRAP ENDPOINTS (GỘP 1 REQUEST)
// ============================================================================

function loginUser(maNV) {
  var code = cleanCode(maNV);
  if (!code) return { ok: false, error: "empty", message: "Vui lòng nhập mã nhân viên." };

  var userMap = getUsersCached();
  var user = userMap[code];
  if (!user) {
    return { ok: false, error: "not_found", message: "Mã nhân viên không tồn tại trong danh sách đăng nhập!" };
  }

  var bundle = getRosterAndHrCached();
  var hr = bundle.hrMap[code] || {};
  var scope = (user.role === "office") ? "staff" : "worker";

  return {
    ok: true,
    maNV: code,
    hoTen: hr.hoTen || user.hoTen || code,
    role: user.role,
    rawRole: user.rawRole,
    roleLabel: user.roleLabel,
    scope: scope,
    xuongPhong: hr.xuongPhong || "PHÒNG KHO",
    boPhan: hr.boPhan || hr.toNhom || (scope === "staff" ? "VĂN PHÒNG" : "KHO"),
    toNhom: hr.toNhom || (scope === "staff" ? "VĂN PHÒNG" : "KHO"),
    viTri: hr.viTri || (user.role === "admin" ? "Quản trị viên" : (user.role === "quanly" ? "Quản lý" : (scope === "staff" ? "Nhân viên kho" : "Công nhân")))
  };
}

function getWorkerDirectory(scope) {
  if (scope === "staff") return getStaffDataCached().roster;
  return getRosterAndHrCached().roster;
}

function getWorkerProfile(maNV, scope) {
  var code = cleanCode(maNV);
  var userMap = getUsersCached();
  var usr = userMap[code] || {};
  var effScope = scope || (usr.role === "office" ? "staff" : "worker");
  var bundle = getRosterAndHrCached();
  var list = effScope === "staff" ? getStaffDataCached().roster : bundle.roster;

  var profile = null;
  for (var i = 0; i < list.length; i++) {
    if (list[i].maNV === code) {
      profile = JSON.parse(JSON.stringify(list[i]));
      break;
    }
  }
  if (!profile) {
    var hr = bundle.hrMap[code] || {};
    profile = {
      maNV: code,
      hoTen: hr.hoTen || usr.hoTen || code,
      xuongPhong: hr.xuongPhong || "PHÒNG KHO",
      boPhan: hr.boPhan || hr.toNhom || (effScope === "staff" ? "VĂN PHÒNG" : "KHO"),
      toNhom: hr.toNhom || (effScope === "staff" ? "VĂN PHÒNG" : "KHO"),
      viTri: hr.viTri || (usr.role === "admin" ? "Quản trị viên" : (usr.role === "quanly" ? "Quản lý" : (effScope === "staff" ? "Nhân viên kho" : "Công nhân"))),
      trangThai: hr.trangThai || "Đang làm việc",
      role: usr.role || (effScope === "staff" ? "office" : "worker"),
      roleLabel: usr.roleLabel || (effScope === "staff" ? "Nhân viên văn phòng" : "Công nhân")
    };
  }

  profile.scope = effScope;
  profile.todayIso = toIsoDate(new Date());
  profile.todayFingerprint = lookupTodayFingerprintFast(code);
  return profile;
}

/**
 * 1 request duy nhất cho Mobile (tự nhận diện Công nhân hay Nhân viên Văn phòng!).
 */
function getMobileBootstrap(maNV, monthStr, scope) {
  var code = cleanCode(maNV);
  var userMap = getUsersCached();
  var usr = userMap[code] || {};
  var effScope = scope || (usr.role === "office" ? "staff" : "worker");
  var profile = getWorkerProfile(code, effScope);
  var isMgr = profile.role === "admin" || profile.role === "quanly" || profile.role === "leader";

  if (effScope === "staff") {
    var sData = getStaffDataCached();
    var targetM = monthStr ? parseMonthParam(monthStr).key : sData.monthKey;
    return {
      scope: "staff",
      profile: profile,
      workers: isMgr ? sData.roster : [],
      defaultMonth: targetM,
      history: buildStaffWorkerHistory(code, targetM, sData, getStaffLogCached())
    };
  }

  var bundleW = getRosterAndHrCached();
  var allNc = getAllNhapCongCached();
  var targetMonth = monthStr ? parseMonthParam(monthStr).key : detectLatestMonth(allNc, bundleW.bcMonth);
  var history = buildWorkerHistory(code, targetMonth, allNc, getAllLogTangCaCached());

  return {
    scope: "worker",
    profile: profile,
    workers: isMgr ? bundleW.roster : [],
    defaultMonth: targetMonth,
    history: history
  };
}

/**
 * 1 request duy nhất cho PC Dashboard (hỗ trợ cả scope="worker" và scope="staff"!).
 */
function getPcBootstrap(monthStr, scope) {
  if (scope === "staff") {
    var sData = getStaffDataCached();
    var sLogs = getStaffLogCached();
    var mKey = monthStr ? parseMonthParam(monthStr).key : sData.monthKey;
    return {
      scope: "staff",
      dashboard: buildStaffDashboardData(sData, sLogs, mKey),
      matrix: buildStaffMonthlyMatrix(sData, sLogs, mKey)
    };
  }

  var bundle = getRosterAndHrCached();
  var allNc = getAllNhapCongCached();
  var allLogs = getAllLogTangCaCached();
  var targetMonth = monthStr ? parseMonthParam(monthStr).key : detectLatestMonth(allNc, bundle.bcMonth);

  return {
    scope: "worker",
    dashboard: buildDashboardData(bundle, allNc, allLogs, targetMonth),
    matrix: buildMonthlyMatrix(bundle, allNc, allLogs, targetMonth)
  };
}

function detectLatestMonth(allNc, fallbackMonth) {
  var maxIso = "";
  for (var i = 0; i < allNc.length; i++) {
    if ((allNc[i].hc > 0 || allNc[i].tc > 0) && allNc[i].d > maxIso) {
      maxIso = allNc[i].d;
    }
  }
  return maxIso ? maxIso.substring(0, 7) : (fallbackMonth || parseMonthParam("").key);
}

// ============================================================================
// 6. BATCH FORMULA-SAFE WRITES INTO NHAP CONG
// ============================================================================

function buildNhapCongRowIndexMap(sh) {
  var maxR = Math.max(sh.getLastRow(), 5);
  var colD = sh.getRange(5, NC_COL.MA_NV, maxR - 4, 1).getValues();
  var colQ = sh.getRange(5, NC_COL.NGAY_LAM, maxR - 4, 1).getValues();

  var existing = {};
  var emptyRows = [];
  for (var i = 0; i < colD.length; i++) {
    var code = cleanCode(colD[i][0]);
    if (!code) {
      emptyRows.push(i + 5);
      continue;
    }
    var iso = toIsoDate(colQ[i][0]);
    if (iso) existing[code + "|" + iso] = i + 5;
  }
  return { existing: existing, emptyRows: emptyRows, lastRow: maxR };
}

function allocateRowFromIndex(sh, idxState, code, dateObj, iso) {
  var key = code + "|" + iso;
  if (idxState.existing[key]) return idxState.existing[key];

  var rowIdx;
  if (idxState.emptyRows.length > 0) {
    rowIdx = idxState.emptyRows.shift();
  } else {
    rowIdx = idxState.lastRow + 1;
    sh.insertRowAfter(idxState.lastRow);
    var formulaCols = [[1, 3], [5, 12], [18, 1], [20, 1], [29, 2], [38, 4]];
    for (var f = 0; f < formulaCols.length; f++) {
      sh.getRange(idxState.lastRow, formulaCols[f][0], 1, formulaCols[f][1])
        .copyTo(sh.getRange(rowIdx, formulaCols[f][0], 1, formulaCols[f][1]));
    }
    idxState.lastRow = rowIdx;
  }

  sh.getRange(rowIdx, NC_COL.MA_NV).setValue(toNumberCode(code));
  sh.getRange(rowIdx, NC_COL.NGAY_LAM).setValue(dateObj);
  idxState.existing[key] = rowIdx;
  return rowIdx;
}

function appendNote(existingNote, addition) {
  var a = String(addition || "").trim();
  if (!a) return String(existingNote || "").trim();
  var e = String(existingNote || "").trim();
  if (!e) return a;
  if (e.indexOf(a) !== -1) return e;
  return e + " | " + a;
}

function submitAttendance(payload) {
  if (payload && payload.scope === "staff") {
    return submitStaffLeave(payload);
  }
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (!payload || !payload.ngay) throw new Error("Thiếu ngày làm việc.");
    var dateObj = parseDateValue(payload.ngay);
    if (!dateObj) throw new Error("Ngày làm việc không hợp lệ.");
    var iso = toIsoDate(dateObj);

    var codes = Array.isArray(payload.maNVs) && payload.maNVs.length ? payload.maNVs : (payload.maNV ? [payload.maNV] : []);
    if (!codes.length) throw new Error("Vui lòng chọn ít nhất 1 công nhân.");

    var shiftKey = String(payload.ca || "CA1").trim().toUpperCase();
    var shift = SHIFT_INDEX[shiftKey] || SHIFT_INDEX.CA1;
    var leaveCode = String(payload.leaveCode || "").trim().toUpperCase();
    var hours = parseNumber(payload.soGioCong);
    var duAn = String(payload.duAn || "").trim();
    var ghiChu = String(payload.ghiChu || "").trim();
    var pcCaDem = Boolean(payload.pcCaDem);
    var pcNgoaiTroi = Boolean(payload.pcNgoaiTroi);

    var workerSS = openWorkerSS();
    var sh = getSheetSafe(workerSS, CONFIG.GIDS.NHAP_CONG, CONFIG.SHEETS.NHAP_CONG);
    if (!sh) throw new Error("Không tìm thấy tab NHAP CONG.");

    var idxState = buildNhapCongRowIndexMap(sh);
    var updated = 0;

    for (var i = 0; i < codes.length; i++) {
      var code = cleanCode(codes[i]);
      if (!code) continue;

      var rowIdx = allocateRowFromIndex(sh, idxState, code, dateObj, iso);

      // Đọc 1 lần vùng U:AB (giữ nguyên cột TC nếu đã có!) và AE:AK
      var shiftVals = sh.getRange(rowIdx, NC_COL.CA1_HC, 1, 8).getValues()[0];
      shiftVals[0] = ""; shiftVals[2] = ""; shiftVals[4] = ""; shiftVals[6] = ""; // xóa các cột HC cũ
      var leaveVals = ["", "", "", "", "", "", ""];

      if (leaveCode && LEAVE_MAP[leaveCode]) {
        var lv = LEAVE_MAP[leaveCode];
        leaveVals[lv.off] = lv.hours;
        if (lv.hours < 8 && hours > 0) shiftVals[shift.hcOff] = hours;
      } else {
        shiftVals[shift.hcOff] = hours > 0 ? hours : 8;
      }

      sh.getRange(rowIdx, NC_COL.CA1_HC, 1, 8).setValues([shiftVals]);
      sh.getRange(rowIdx, NC_COL.PHEP_NAM, 1, 7).setValues([leaveVals]);

      if (duAn) sh.getRange(rowIdx, NC_COL.DU_AN).setValue(duAn);
      if (pcCaDem || pcNgoaiTroi || ghiChu) {
        var extraRange = sh.getRange(rowIdx, NC_COL.PC_CA_DEM, 1, 4); // AP:AS
        var extraVals = extraRange.getValues()[0];
        if (pcCaDem) extraVals[0] = 1;
        if (pcNgoaiTroi) extraVals[2] = duAn || 1;
        if (ghiChu) extraVals[3] = appendNote(extraVals[3], ghiChu);
        extraRange.setValues([extraVals]);
      }
      updated++;
    }

    SpreadsheetApp.flush();
    invalidateDataCache();
    return {
      updated: updated,
      ngay: toDisplayDate(dateObj),
      message: "Đã cập nhật chấm công vào NHAP CONG cho " + updated + " công nhân (ngày " + toDisplayDate(dateObj) + ")."
    };
  } finally {
    lock.releaseLock();
  }
}

function submitOvertime(payload) {
  if (payload && payload.scope === "staff") {
    return submitStaffOvertime(payload);
  }
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (!payload || !payload.ngay) throw new Error("Thiếu ngày tăng ca.");
    var dateObj = parseDateValue(payload.ngay);
    if (!dateObj) throw new Error("Ngày tăng ca không hợp lệ.");
    var iso = toIsoDate(dateObj);

    var codes = Array.isArray(payload.maNVs) && payload.maNVs.length ? payload.maNVs : (payload.maNV ? [payload.maNV] : []);
    if (!codes.length) throw new Error("Vui lòng chọn ít nhất 1 công nhân.");

    var tuGio = formatTimeCell(payload.tuGio || "16:30");
    var denGio = formatTimeCell(payload.denGio || "18:30");
    var soGioTC = payload.soGioTC ? parseNumber(payload.soGioTC) : calcHoursFromTimes(tuGio, denGio, dateObj.getDay() === 0);
    if (soGioTC <= 0) throw new Error("Khung giờ tăng ca không hợp lệ (số giờ phải > 0).");

    var shiftKey = String(payload.ca || "CA1").trim().toUpperCase();
    var shift = SHIFT_INDEX[shiftKey] || SHIFT_INDEX.CA1;
    var duAn = String(payload.duAn || "Chung").trim() || "Chung";
    var costCenter = String(payload.costCenter || "Chung").trim() || "Chung";
    var noiDung = String(payload.noiDung || "").trim();
    if (!noiDung) throw new Error("Vui lòng nhập nội dung / lý do tăng ca.");

    var pcDen0h = Boolean(payload.pcDen0h);
    var pcNgoaiTroi = Boolean(payload.pcNgoaiTroi);

    var workerSS = openWorkerSS();
    var shNC = getSheetSafe(workerSS, CONFIG.GIDS.NHAP_CONG, CONFIG.SHEETS.NHAP_CONG);
    if (!shNC) throw new Error("Không tìm thấy tab NHAP CONG.");

    var bundle = getRosterAndHrCached();
    var userMap = getUsersCached();
    var idxState = buildNhapCongRowIndexMap(shNC);
    var otItems = [];
    var updated = 0;

    for (var i = 0; i < codes.length; i++) {
      var code = cleanCode(codes[i]);
      if (!code) continue;

      var rowIdx = allocateRowFromIndex(shNC, idxState, code, dateObj, iso);

      // Giữ nguyên các cột HC, chỉ cập nhật cột TC của ca chọn
      var shiftVals = shNC.getRange(rowIdx, NC_COL.CA1_HC, 1, 8).getValues()[0];
      shiftVals[1] = ""; shiftVals[3] = ""; shiftVals[5] = ""; shiftVals[7] = "";
      shiftVals[shift.tcOff] = soGioTC;
      shNC.getRange(rowIdx, NC_COL.CA1_HC, 1, 8).setValues([shiftVals]);

      if (duAn && duAn !== "Chung") shNC.getRange(rowIdx, NC_COL.DU_AN).setValue(duAn);

      var extraRange = shNC.getRange(rowIdx, NC_COL.PC_CA_DEM, 1, 4);
      var extraVals = extraRange.getValues()[0];
      if (pcDen0h) extraVals[1] = 1;
      if (pcNgoaiTroi) extraVals[2] = duAn || 1;
      extraVals[3] = appendNote(extraVals[3], "TC " + tuGio + "-" + denGio + " (" + soGioTC + "h): " + noiDung);
      extraRange.setValues([extraVals]);

      var hr = bundle.hrMap[code] || {};
      var usr = userMap[code] || {};
      otItems.push({
        maNV: code,
        hoTen: hr.hoTen || usr.hoTen || code,
        duAn: duAn,
        costCenter: costCenter,
        tuGio: tuGio,
        denGio: denGio,
        soGioTC: soGioTC,
        noiDung: noiDung
      });
      updated++;
    }

    // Ghi đồng bộ vào Sheet Tăng ca & Lý do chính thức (NHAP LIỆU, gid=514599121)
    appendOrUpdateOtNhapLieuRows(dateObj, otItems);

    SpreadsheetApp.flush();
    invalidateDataCache();
    return {
      updated: updated,
      soGioTC: soGioTC,
      ngay: toDisplayDate(dateObj),
      message: "Đã đăng ký tăng ca " + soGioTC + " giờ cho " + updated + " công nhân (đồng bộ NHAP CONG + NHAP LIỆU)."
    };
  } finally {
    lock.releaseLock();
  }
}

// ============================================================================
// 7. BUILDERS FOR HISTORY, DASHBOARD, MATRIX & PRINT FORMS
// ============================================================================

function buildWorkerHistory(code, monthKey, allNc, allLogs) {
  var logByDate = {};
  for (var l = 0; l < allLogs.length; l++) {
    if (allLogs[l].m === code && allLogs[l].d.indexOf(monthKey) === 0) {
      logByDate[allLogs[l].d] = allLogs[l];
    }
  }

  var items = [];
  var totalHC = 0, totalTC = 0, totalTCWeekday = 0, totalTCSunday = 0;

  for (var i = 0; i < allNc.length; i++) {
    var rec = allNc[i];
    if (rec.m !== code || rec.d.indexOf(monthKey) !== 0) continue;

    var log = logByDate[rec.d] || null;
    totalHC += rec.hc;
    if (rec.tc > 0) {
      totalTC += rec.tc;
      if (rec.sun) totalTCSunday += rec.tc;
      else totalTCWeekday += rec.tc;
    }

    items.push({
      ngayIso: rec.d,
      ngay: toDisplayDate(rec.d),
      thu: getWeekdayVi(rec.d),
      isSunday: Boolean(rec.sun),
      ca: log ? log.ca : rec.ca,
      gioHC: rec.hc,
      gioTC: rec.tc,
      leaveCode: rec.lv,
      leaveLabel: rec.lv && LEAVE_MAP[rec.lv] ? LEAVE_MAP[rec.lv].label : "",
      tuGio: log ? log.s : "",
      denGio: log ? log.e : "",
      duAn: (log && log.pj) || rec.pj || "",
      noiDung: (log && log.rs) || rec.nt || "",
      handkey: rec.hk
    });
  }

  items.sort(function (a, b) { return a.ngayIso < b.ngayIso ? 1 : (a.ngayIso > b.ngayIso ? -1 : 0); });

  return {
    month: monthKey,
    tongGioHC: round2(totalHC),
    tongNgayCong: round2(totalHC / 8),
    tongGioTC: round2(totalTC),
    tongTCThuong: round2(totalTCWeekday),
    tongTCCN: round2(totalTCSunday),
    items: items
  };
}

function getWorkerHistory(maNV, monthStr, scope) {
  var code = cleanCode(maNV);
  var m = parseMonthParam(monthStr);
  if (scope === "staff") {
    return buildStaffWorkerHistory(code, m.key, getStaffDataCached(), getStaffLogCached());
  }
  return buildWorkerHistory(code, m.key, getAllNhapCongCached(), getAllLogTangCaCached());
}

function buildDashboardData(bundle, allNc, allLogs, defaultMonth) {
  var roster = bundle.roster;
  var hrMap = bundle.hrMap;

  var logLookup = {};
  for (var l = 0; l < allLogs.length; l++) {
    logLookup[allLogs[l].m + "|" + allLogs[l].d] = allLogs[l];
  }

  var todayIso = toIsoDate(new Date());
  var todayCC = 0, todayTC = 0, latestDateIso = "";
  var logs = [];

  for (var i = 0; i < allNc.length; i++) {
    var rec = allNc[i];
    if (rec.hc <= 0 && rec.tc <= 0 && !rec.lv) continue;
    if (rec.d > latestDateIso) latestDateIso = rec.d;

    var log = logLookup[rec.m + "|" + rec.d] || null;
    var empName = rec.n || (hrMap[rec.m] ? hrMap[rec.m].hoTen : rec.m);

    if (rec.hc > 0 || rec.lv) {
      if (rec.d === todayIso) todayCC++;
      logs.push({
        ngayIso: rec.d,
        ngay: toDisplayDate(rec.d),
        maNV: rec.m,
        hoTen: empName,
        loai: rec.lv ? "Nghỉ phép" : "Chấm Công",
        chiTiet: rec.lv ? (rec.lv + (rec.hc > 0 ? " + " + rec.hc + "h HC" : "")) : (rec.ca + " • " + rec.hc + "h"),
        ghiChu: rec.hk ? ("Vân tay: " + rec.hk + (rec.nt ? " | " + rec.nt : "")) : (rec.nt || "NHAP CONG")
      });
    }

    if (rec.tc > 0) {
      if (rec.d === todayIso) todayTC++;
      logs.push({
        ngayIso: rec.d,
        ngay: toDisplayDate(rec.d),
        maNV: rec.m,
        hoTen: empName,
        loai: "Tăng Ca",
        chiTiet: (log && log.s && log.e) ? (log.s + "–" + log.e + " (" + rec.tc + "h)") : (rec.ca + " • +" + rec.tc + "h"),
        ghiChu: (log && log.rs) ? log.rs : (rec.nt || (rec.pj ? "Dự án: " + rec.pj : "Tăng ca sản xuất"))
      });
    }
  }

  var latestCC = 0, latestTC = 0;
  if (latestDateIso) {
    for (var j = 0; j < logs.length; j++) {
      if (logs[j].ngayIso !== latestDateIso) continue;
      if (logs[j].loai === "Tăng Ca") latestTC++;
      else latestCC++;
    }
  }

  logs.sort(function (a, b) { return a.ngayIso < b.ngayIso ? 1 : (a.ngayIso > b.ngayIso ? -1 : 0); });

  var activeCount = 0;
  for (var r = 0; r < roster.length; r++) {
    if (String(roster[r].trangThai || "").toLowerCase().indexOf("nghỉ") === -1) activeCount++;
  }

  return {
    defaultMonth: defaultMonth,
    stats: {
      todayIso: todayIso,
      todayCC: todayCC,
      todayTC: todayTC,
      latestDateDisplay: latestDateIso ? toDisplayDate(latestDateIso) : "",
      latestCC: latestCC,
      latestTC: latestTC,
      totalWorkers: roster.length,
      activeWorkers: activeCount
    },
    workers: roster,
    logs: logs.slice(0, 600)
  };
}

function getDashboardData(monthStr, scope) {
  if (scope === "staff") {
    var sData = getStaffDataCached();
    var mKey = monthStr ? parseMonthParam(monthStr).key : sData.monthKey;
    return buildStaffDashboardData(sData, getStaffLogCached(), mKey);
  }
  var bundle = getRosterAndHrCached();
  var allNc = getAllNhapCongCached();
  var allLogs = getAllLogTangCaCached();
  var targetMonth = monthStr ? parseMonthParam(monthStr).key : detectLatestMonth(allNc);
  return buildDashboardData(bundle, allNc, allLogs, targetMonth);
}

function buildMonthlyMatrix(bundle, allNc, allLogs, monthKey) {
  var m = parseMonthParam(monthKey);
  var daysInMonth = new Date(m.year, m.month, 0).getDate();
  var roster = bundle.roster;
  var hrMap = bundle.hrMap;

  var logLookup = {};
  for (var l = 0; l < allLogs.length; l++) {
    if (allLogs[l].d.indexOf(m.key) === 0) {
      logLookup[allLogs[l].m + "|" + allLogs[l].d] = allLogs[l];
    }
  }

  var empMap = {};
  var ordered = [];
  for (var i = 0; i < roster.length; i++) {
    var w = roster[i];
    var item = {
      maNV: w.maNV, hoTen: w.hoTen, xuongPhong: w.xuongPhong, boPhan: w.boPhan,
      toNhom: w.toNhom, viTri: w.viTri, trangThai: w.trangThai,
      days: {}, tongGioHC: 0, tongNgayCong: 0, tongTCThuong: 0, tongTCCN: 0,
      tongGioTC: 0, gioPhep: 0, gioKhongLuong: 0, congCom: 0, otDetails: []
    };
    empMap[w.maNV] = item;
    ordered.push(item);
  }

  for (var j = 0; j < allNc.length; j++) {
    var rec = allNc[j];
    if (rec.d.indexOf(m.key) !== 0) continue;

    var emp = empMap[rec.m];
    if (!emp) {
      var hr = hrMap[rec.m] || {};
      emp = {
        maNV: rec.m, hoTen: rec.n || hr.hoTen || rec.m,
        xuongPhong: hr.xuongPhong || "PHÒNG KHO", boPhan: hr.boPhan || "KHO",
        toNhom: hr.toNhom || "KHO", viTri: hr.viTri || "Công nhân",
        trangThai: hr.trangThai || "Đang làm việc",
        days: {}, tongGioHC: 0, tongNgayCong: 0, tongTCThuong: 0, tongTCCN: 0,
        tongGioTC: 0, gioPhep: 0, gioKhongLuong: 0, congCom: 0, otDetails: []
      };
      empMap[rec.m] = emp;
      ordered.push(emp);
    }

    var log = logLookup[rec.m + "|" + rec.d] || null;
    var dayKey = String(rec.day);
    var cell = emp.days[dayKey] || { hc: 0, tc: 0, leave: "", ca: rec.ca, handkey: "", reason: "", tuGio: "", denGio: "" };
    cell.hc = round2(cell.hc + rec.hc);
    cell.tc = round2(cell.tc + rec.tc);
    if (rec.lv) cell.leave = rec.lv;
    if (rec.hk) cell.handkey = rec.hk;
    if (log && log.rs) cell.reason = log.rs;
    else if (rec.nt) cell.reason = rec.nt;
    if (log) { cell.tuGio = log.s; cell.denGio = log.e; }
    emp.days[dayKey] = cell;

    emp.tongGioHC = round2(emp.tongGioHC + rec.hc);
    if (rec.hc >= 5.5 || (rec.sun && rec.tc >= 5.5)) emp.congCom += 1;
    if (rec.lv === "PP") emp.gioPhep += 8;
    else if (rec.lv === "P") emp.gioPhep += 4;
    else if (rec.lv === "KL" || rec.lv === "KLD") emp.gioKhongLuong += 8;

    if (rec.tc > 0) {
      emp.tongGioTC = round2(emp.tongGioTC + rec.tc);
      if (rec.sun) emp.tongTCCN = round2(emp.tongTCCN + rec.tc);
      else emp.tongTCThuong = round2(emp.tongTCThuong + rec.tc);

      emp.otDetails.push({
        ngay: toDisplayDate(rec.d),
        ngayIso: rec.d,
        thu: getWeekdayVi(rec.d),
        isSunday: Boolean(rec.sun),
        ca: log ? log.ca : rec.ca,
        tuGio: log ? log.s : "",
        denGio: log ? log.e : "",
        soGio: rec.tc,
        noiDung: (log && log.rs) || rec.nt || (rec.pj ? "Dự án: " + rec.pj : "Tăng ca công việc kho/xưởng")
      });
    }
  }

  var sumNgayCong = 0, sumGioTC = 0, countActive = 0, countGe40 = 0;
  for (var k = 0; k < ordered.length; k++) {
    var e = ordered[k];
    e.tongNgayCong = round2(e.tongGioHC / 8);
    sumNgayCong = round2(sumNgayCong + e.tongNgayCong);
    sumGioTC = round2(sumGioTC + e.tongGioTC);
    if (e.tongGioHC > 0 || e.tongGioTC > 0) countActive++;
    if (e.tongGioTC >= 40) countGe40++;
  }

  return {
    month: m.key, year: m.year, monthNum: m.month, daysInMonth: daysInMonth,
    summary: { tongNgayCong: sumNgayCong, tongGioTC: sumGioTC, soNvCoCong: countActive, soNvTren40h: countGe40 },
    employees: ordered
  };
}

function getMonthlyMatrix(monthStr, scope) {
  if (scope === "staff") {
    var sData = getStaffDataCached();
    return buildStaffMonthlyMatrix(sData, getStaffLogCached(), monthStr || sData.monthKey);
  }
  var bundle = getRosterAndHrCached();
  return buildMonthlyMatrix(bundle, getAllNhapCongCached(), getAllLogTangCaCached(), monthStr);
}

// ============================================================================
// 8. PRINT FORMS DATA & ADJUSTMENTS
// ============================================================================

/**
 * [v2.8] GỘP CHUNG PHIẾU 15 CỘT CỦA CẢ CÔNG NHÂN & NHÂN VIÊN VĂN PHÒNG THÀNH 1 PHIẾU DUY NHẤT!
 * - Lấy toàn bộ dữ liệu ngày đó trên NHAP LIỆU (cả 2 khối, không trùng lặp, giữ nguyên thứ tự).
 * - Bổ sung các dòng có giờ tăng ca trên NHAP CONG (Công nhân) hoặc TANG CA (Nhân viên VP) nếu chưa có trên NHAP LIỆU.
 * - Gắn `rowScope` ("worker" / "staff") cho từng dòng để khi Chốt & Lưu sẽ ghi đúng về Sheet của từng người.
 */
function getDailyOTForm(dateStr, mode, requesterMaNV, scope) {
  var dateObj = parseDateValue(dateStr);
  if (!dateObj) throw new Error("Ngày trích xuất không hợp lệ.");
  var iso = toIsoDate(dateObj);
  var displayDate = toDisplayDate(dateObj);
  var filterSingle = String(mode || "all").toLowerCase() === "single" ? cleanCode(requesterMaNV) : "";

  var bundle = getRosterAndHrCached();
  var hrMap = bundle.hrMap;
  var userMap = getUsersCached();
  var workerSet = {};
  bundle.roster.forEach(function (w) { workerSet[w.maNV] = true; });

  var sData = getStaffDataCached();
  var staffSet = {};
  var staffNameMap = {};
  sData.roster.forEach(function (s) { staffSet[s.maNV] = true; staffNameMap[s.maNV] = s.hoTen; });

  var allLogs = getAllLogTangCaCached();
  var allNc = getAllNhapCongCached();

  var rows = [];
  var seenMaNV = {};

  function detectRowScope(maNV) {
    var u = userMap[maNV];
    if (u && u.role === "office") return "staff";
    if (staffSet[maNV] && !workerSet[maNV]) return "staff";
    return "worker";
  }

  // 1. Lấy tất cả dòng từ NHAP LIỆU (cả Công nhân & Văn phòng), duyệt từ cuối lên đầu để ưu tiên dòng mới nhất nếu trùng
  for (var i = allLogs.length - 1; i >= 0; i--) {
    var lg = allLogs[i];
    if (lg.d !== iso) continue;
    if (filterSingle && lg.m !== filterSingle) continue;
    if (seenMaNV[lg.m]) continue;
    seenMaNV[lg.m] = true;

    var usr = userMap[lg.m];
    var rScope = detectRowScope(lg.m);
    var defFrom = rScope === "staff" ? "17:00" : "16:30";
    var defTo = rScope === "staff" ? "19:00" : "18:30";
    rows.push({
      logRowIndex: lg.ri,
      rowScope: rScope,
      maNV: lg.m,
      hoTen: lg.n || staffNameMap[lg.m] || (hrMap[lg.m] ? hrMap[lg.m].hoTen : (usr ? usr.hoTen : lg.m)),
      project: lg.pj,
      costCenter: lg.cc,
      ngayIso: iso,
      ngay: displayDate,
      ca: rScope === "staff" ? "VP" : (lg.ca || "CA1"),
      propFrom: lg.ps || lg.s || defFrom,
      propTo: lg.pe || lg.e || defTo,
      actFrom: lg.s || lg.ps || defFrom,
      actTo: lg.e || lg.pe || defTo,
      totalHours: lg.h,
      nightShift: Boolean(lg.ns),
      reason: lg.rs || (rScope === "staff" ? "Tăng ca văn phòng" : "Tăng ca sản xuất")
    });
  }
  rows.reverse();

  // 2. Bổ sung Công nhân có tăng ca trong NHAP CONG nhưng chưa có dòng trên NHAP LIỆU
  for (var j = 0; j < allNc.length; j++) {
    var nc = allNc[j];
    if (nc.d !== iso || nc.tc <= 0 || seenMaNV[nc.m]) continue;
    if (filterSingle && nc.m !== filterSingle) continue;
    seenMaNV[nc.m] = true;

    var defaultStart = nc.sun ? "07:30" : "16:30";
    var endH = nc.sun ? (7.5 + nc.tc + (nc.tc >= 5 ? 1.5 : 0)) : (16.5 + nc.tc);
    var defaultEnd = pad2(Math.floor(endH) % 24) + ":" + pad2(Math.round((endH - Math.floor(endH)) * 60));

    rows.push({
      logRowIndex: 0,
      rowScope: "worker",
      maNV: nc.m,
      hoTen: nc.n || (hrMap[nc.m] ? hrMap[nc.m].hoTen : nc.m),
      project: nc.pj || "Chung",
      costCenter: "Chung",
      ngayIso: iso,
      ngay: displayDate,
      ca: nc.ca || "CA1",
      propFrom: defaultStart,
      propTo: defaultEnd,
      actFrom: defaultStart,
      actTo: defaultEnd,
      totalHours: nc.tc,
      nightShift: nc.ca !== "CA1",
      reason: nc.nt || "Tăng ca theo kế hoạch sản xuất"
    });
  }

  // 3. Bổ sung Nhân viên VP có tăng ca trong TANG CA nhưng chưa có dòng trên NHAP LIỆU
  for (var sIdx = 0; sIdx < sData.entries.length; sIdx++) {
    var se = sData.entries[sIdx];
    if (se.d !== iso || se.tc <= 0 || seenMaNV[se.m]) continue;
    if (filterSingle && se.m !== filterSingle) continue;
    seenMaNV[se.m] = true;

    var sStart = se.sun ? "07:30" : "17:00";
    var sEndH = se.sun ? (7.5 + se.tc + (se.tc >= 5 ? 1.5 : 0)) : (17 + se.tc);
    var sEnd = pad2(Math.floor(sEndH) % 24) + ":" + pad2(Math.round((sEndH - Math.floor(sEndH)) * 60));

    rows.push({
      logRowIndex: 0,
      rowScope: "staff",
      maNV: se.m,
      hoTen: se.n || staffNameMap[se.m] || se.m,
      project: "Chung",
      costCenter: "Chung",
      ngayIso: iso,
      ngay: displayDate,
      ca: "VP",
      propFrom: sStart,
      propTo: sEnd,
      actFrom: sStart,
      actTo: sEnd,
      totalHours: se.tc,
      nightShift: false,
      reason: "Tăng ca Khối Văn phòng"
    });
  }

  return { ngayIso: iso, ngay: displayDate, rows: rows };
}

/**
 * [v2.8] Lưu điều chỉnh phiếu 15 cột gộp: tự động phân luồng Công nhân -> NHAP CONG, Nhân viên VP -> TANG CA,
 * và đồng bộ toàn bộ vào NHAP LIỆU trong 1 lần duy nhất!
 */
function saveDailyOTAdjustments(dateStr, rows, scope) {
  var dateObj = parseDateValue(dateStr);
  if (!dateObj || !Array.isArray(rows) || !rows.length) return { updated: 0 };

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var bundle = getRosterAndHrCached();
    var userMap = getUsersCached();
    var workerSet = {};
    bundle.roster.forEach(function (w) { workerSet[w.maNV] = true; });
    var sData = getStaffDataCached();
    var staffSet = {};
    sData.roster.forEach(function (s) { staffSet[s.maNV] = true; });

    var iso = toIsoDate(dateObj);
    var shNC = null;
    var idxState = null;
    var shTC = null;
    var staffColIdx = -1;
    var otItems = [];
    var updated = 0;

    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var code = cleanCode(r.maNV);
      if (!code) continue;

      var hours = parseNumber(r.totalHours);
      var usr = userMap[code];
      var isStaffRow = (r.rowScope === "staff") ||
        (r.ca === "VP") ||
        (usr && usr.role === "office") ||
        (staffSet[code] && !workerSet[code]);

      if (isStaffRow) {
        if (!shTC) {
          var staffSS = openStaffSS();
          shTC = getSheetSafe(staffSS, CONFIG.GIDS.STAFF_TANG_CA, CONFIG.SHEETS.STAFF_TANG_CA);
          if (shTC) staffColIdx = findStaffDateCol(shTC, dateObj);
        }
        if (shTC && staffColIdx > 0) {
          var sRow = findOrCreateStaffMatrixRow(shTC, code, r.hoTen || (usr ? usr.hoTen : code), true);
          shTC.getRange(sRow, staffColIdx).setValue(hours > 0 ? hours : "");
        }
      } else {
        if (!shNC) {
          var workerSS = openWorkerSS();
          shNC = getSheetSafe(workerSS, CONFIG.GIDS.NHAP_CONG, CONFIG.SHEETS.NHAP_CONG);
          if (shNC) idxState = buildNhapCongRowIndexMap(shNC);
        }
        if (shNC && idxState) {
          var shiftKey = String(r.ca || "CA1").toUpperCase();
          var shift = SHIFT_INDEX[shiftKey] || SHIFT_INDEX.CA1;
          var ncRow = allocateRowFromIndex(shNC, idxState, code, dateObj, iso);
          var shiftVals = shNC.getRange(ncRow, NC_COL.CA1_HC, 1, 8).getValues()[0];
          shiftVals[1] = ""; shiftVals[3] = ""; shiftVals[5] = ""; shiftVals[7] = "";
          if (hours > 0) shiftVals[shift.tcOff] = hours;
          shNC.getRange(ncRow, NC_COL.CA1_HC, 1, 8).setValues([shiftVals]);
        }
      }

      var hr = bundle.hrMap[code] || {};
      otItems.push({
        logRowIndex: r.logRowIndex,
        maNV: code,
        hoTen: r.hoTen || hr.hoTen || (usr ? usr.hoTen : code),
        duAn: r.project || "Chung",
        costCenter: r.costCenter || "Chung",
        propFrom: r.propFrom || r.actFrom || (isStaffRow ? "17:00" : "16:30"),
        propTo: r.propTo || r.actTo || (isStaffRow ? "19:00" : "18:30"),
        actFrom: r.actFrom || r.propFrom || (isStaffRow ? "17:00" : "16:30"),
        actTo: r.actTo || r.propTo || (isStaffRow ? "19:00" : "18:30"),
        soGioTC: hours,
        noiDung: r.reason || ""
      });
      updated++;
    }

    appendOrUpdateOtNhapLieuRows(dateObj, otItems);
    SpreadsheetApp.flush();
    invalidateDataCache();
    return { updated: updated };
  } finally {
    lock.releaseLock();
  }
}

function getPersonalOTForm(maNV, monthStr, scope) {
  if (scope === "staff") {
    return getStaffPersonalOTForm(maNV, monthStr);
  }
  var code = cleanCode(maNV);
  var m = parseMonthParam(monthStr);
  var hist = getWorkerHistory(code, m.key);
  var profile = getWorkerProfile(code);

  var rows = [];
  for (var i = hist.items.length - 1; i >= 0; i--) {
    var it = hist.items[i];
    if (it.gioTC <= 0) continue;

    var defaultStart = it.tuGio || (it.isSunday ? "07:30" : "16:30");
    var endH = it.isSunday ? (7.5 + it.gioTC + (it.gioTC >= 5 ? 1 : 0)) : (16.5 + it.gioTC);
    var defaultEnd = it.denGio || (pad2(Math.floor(endH) % 24) + ":" + pad2(Math.round((endH - Math.floor(endH)) * 60)));

    rows.push({
      ngayIso: it.ngayIso, ngay: it.ngay, thu: it.thu, isSunday: it.isSunday, ca: it.ca || "CA1",
      noiDung: it.noiDung || "Tăng ca sản xuất", tuGio: defaultStart, denGio: defaultEnd,
      gioThuong: it.isSunday ? 0 : it.gioTC, gioCN: it.isSunday ? it.gioTC : 0
    });
  }

  return { month: m.key, monthNum: pad2(m.month), year: String(m.year), employee: profile, rows: rows };
}

function savePersonalOTAdjustments(maNV, monthStr, rows, scope) {
  if (scope === "staff") {
    return saveStaffPersonalOTAdjustments(maNV, monthStr, rows);
  }
  var code = cleanCode(maNV);
  if (!code || !Array.isArray(rows) || !rows.length) return { updated: 0 };

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var workerSS = openWorkerSS();
    var shNC = getSheetSafe(workerSS, CONFIG.GIDS.NHAP_CONG, CONFIG.SHEETS.NHAP_CONG);
    var idxState = buildNhapCongRowIndexMap(shNC);
    var usrMap = getUsersCached();
    var empName = usrMap[code] ? usrMap[code].hoTen : code;
    var updated = 0;

    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var dObj = parseDateValue(r.ngayIso || r.ngay);
      if (!dObj) continue;
      var hours = round2(parseNumber(r.gioThuong) + parseNumber(r.gioCN));
      var shift = SHIFT_INDEX[String(r.ca || "CA1").toUpperCase()] || SHIFT_INDEX.CA1;
      var ncRow = allocateRowFromIndex(shNC, idxState, code, dObj, toIsoDate(dObj));
      var shiftVals = shNC.getRange(ncRow, NC_COL.CA1_HC, 1, 8).getValues()[0];
      shiftVals[1] = ""; shiftVals[3] = ""; shiftVals[5] = ""; shiftVals[7] = "";
      if (hours > 0) shiftVals[shift.tcOff] = hours;
      shNC.getRange(ncRow, NC_COL.CA1_HC, 1, 8).setValues([shiftVals]);
      if (r.noiDung) {
        shNC.getRange(ncRow, NC_COL.GHI_CHU).setValue("TC " + (r.tuGio || "") + "-" + (r.denGio || "") + " (" + hours + "h): " + r.noiDung);
      }
      appendOrUpdateOtNhapLieuRows(dObj, [{
        maNV: code, hoTen: empName,
        tuGio: r.tuGio || "16:30", denGio: r.denGio || "18:30",
        soGioTC: hours, noiDung: r.noiDung || ""
      }]);
      updated++;
    }
    SpreadsheetApp.flush();
    invalidateDataCache();
    return { updated: updated };
  } finally {
    lock.releaseLock();
  }
}

function getOver40Report(monthStr, minHours, scope) {
  var threshold = minHours !== undefined && minHours !== null ? parseNumber(minHours) : 40;
  var matrix = getMonthlyMatrix(monthStr, scope);
  var list = [];

  for (var i = 0; i < matrix.employees.length; i++) {
    var e = matrix.employees[i];
    if (threshold > 0 ? e.tongGioTC < threshold : e.tongGioTC <= 0) continue;

    var reasonsMap = {};
    var reasons = [];
    for (var d = 0; d < e.otDetails.length; d++) {
      var r = String(e.otDetails[d].noiDung || "").trim();
      if (r && !reasonsMap[r]) { reasonsMap[r] = true; reasons.push(r); }
    }

    list.push({
      maNV: e.maNV, hoTen: e.hoTen, viTri: e.viTri, boPhan: e.xuongPhong || e.toNhom,
      lyDo: reasons.slice(0, 3).join("; ") || "Đáp ứng tiến độ sản xuất & xuất hàng nhà máy",
      gioThuong: e.tongTCThuong, gioCN: e.tongTCCN, tongGio: e.tongGioTC
    });
  }

  list.sort(function (a, b) { return b.tongGio - a.tongGio; });
  return { month: matrix.month, monthNum: pad2(matrix.monthNum), year: String(matrix.year), minHours: threshold, rows: list };
}

// ============================================================================
// 9. SUPER ADMIN CONSOLE APIs (CHỈ DÀNH CHO ROLE = admin)
// ============================================================================

function getUserSheetDirect() {
  var ss = openUserSS();
  return getSheetSafe(ss, CONFIG.USER_SHEET_GID, "Trang tính1") || ss.getSheets()[0];
}

function readAllUsersFresh() {
  var sh = getUserSheetDirect();
  var lastRow = Math.min(sh.getLastRow(), 1000);
  var list = [];
  if (lastRow < 2) return list;
  var vals = sh.getRange(2, 1, lastRow - 1, 3).getDisplayValues();
  for (var i = 0; i < vals.length; i++) {
    var code = cleanCode(vals[i][0]);
    if (!code) continue;
    var info = normalizeRole(vals[i][2]);
    list.push({
      rowIndex: i + 2,
      maNV: code,
      hoTen: String(vals[i][1] || "").trim(),
      role: info.role,
      rawRole: info.rawRole,
      roleLabel: info.label,
      group: info.group
    });
  }
  return list;
}

function adminGetConsoleData(actorMaNV, monthStr, scope) {
  assertSuperAdmin(actorMaNV);
  var effScope = scope === "staff" ? "staff" : "worker";

  var users = readAllUsersFresh();
  var bundle = getRosterAndHrCached();
  var sData = getStaffDataCached();

  var bcSet = {};
  bundle.roster.forEach(function (w) { bcSet[w.maNV] = true; });
  var staffSet = {};
  sData.roster.forEach(function (s) { staffSet[s.maNV] = true; });

  var enrichedUsers = users.map(function (u) {
    var hr = bundle.hrMap[u.maNV] || {};
    return {
      rowIndex: u.rowIndex,
      maNV: u.maNV,
      hoTen: u.hoTen || hr.hoTen || u.maNV,
      role: u.role,
      rawRole: u.rawRole,
      roleLabel: u.roleLabel,
      xuongPhong: hr.xuongPhong || "",
      toNhom: hr.toNhom || "",
      viTri: hr.viTri || "",
      trangThaiHR: hr.trangThai || "",
      inHR: Boolean(hr.maNV),
      inBC: Boolean(bcSet[u.maNV]),
      inStaffSheet: Boolean(staffSet[u.maNV])
    };
  });

  var counts = { total: enrichedUsers.length, admin: 0, quanly: 0, leader: 0, worker: 0, office: 0 };
  enrichedUsers.forEach(function (u) {
    if (counts[u.role] !== undefined) counts[u.role]++;
  });

  if (effScope === "staff") {
    var targetStaffMonth = monthStr ? parseMonthParam(monthStr).key : sData.monthKey;
    var sLogs = getStaffLogCached();
    var sLogMap = {};
    sLogs.forEach(function (lg) { sLogMap[lg.m + "|" + lg.d] = lg; });

    var staffEntries = [];
    sData.entries.forEach(function (e) {
      if (e.d.indexOf(targetStaffMonth) !== 0) return;
      var lg = sLogMap[e.m + "|" + e.d] || null;
      staffEntries.push({
        maNV: e.m,
        hoTen: e.n,
        ngayIso: e.d,
        ngayDisplay: toDisplayDate(e.d),
        thu: getWeekdayVi(e.d),
        ca: "VP",
        gioHC: 0,
        gioTC: e.tc,
        leaveCode: e.lv > 0 ? (e.lv >= 8 ? "PP" : "P") : "",
        leaveHours: e.lv,
        duAn: (lg && lg.pj) || "",
        tuGio: lg ? lg.s : "",
        denGio: lg ? lg.e : "",
        ghiChu: (lg && lg.rs) || "",
        handkey: ""
      });
    });
    staffEntries.sort(function (a, b) {
      return a.ngayIso < b.ngayIso ? 1 : (a.ngayIso > b.ngayIso ? -1 : a.maNV.localeCompare(b.maNV));
    });

    return {
      version: CONFIG.VERSION,
      scope: "staff",
      month: targetStaffMonth,
      counts: counts,
      users: enrichedUsers,
      workers: bundle.roster,
      staffRoster: sData.roster,
      entries: staffEntries
    };
  }

  var allNc = getAllNhapCongCached();
  var allLogs = getAllLogTangCaCached();
  var targetMonth = monthStr ? parseMonthParam(monthStr).key : detectLatestMonth(allNc, bundle.bcMonth);

  var logLookup = {};
  allLogs.forEach(function (lg) {
    if (lg.d.indexOf(targetMonth) === 0) logLookup[lg.m + "|" + lg.d] = lg;
  });

  var monthEntries = [];
  allNc.forEach(function (rec) {
    if (rec.d.indexOf(targetMonth) !== 0) return;
    if (rec.hc <= 0 && rec.tc <= 0 && !rec.lv) return;
    var lg = logLookup[rec.m + "|" + rec.d] || null;
    monthEntries.push({
      maNV: rec.m,
      hoTen: rec.n || (bundle.hrMap[rec.m] ? bundle.hrMap[rec.m].hoTen : rec.m),
      ngayIso: rec.d,
      ngayDisplay: toDisplayDate(rec.d),
      thu: getWeekdayVi(rec.d),
      ca: rec.ca || "CA1",
      gioHC: rec.hc,
      gioTC: rec.tc,
      leaveCode: rec.lv || "",
      duAn: (lg && lg.pj) || rec.pj || "",
      tuGio: lg ? lg.s : "",
      denGio: lg ? lg.e : "",
      ghiChu: (lg && lg.rs) || rec.nt || "",
      handkey: rec.hk || ""
    });
  });

  monthEntries.sort(function (a, b) {
    return a.ngayIso < b.ngayIso ? 1 : (a.ngayIso > b.ngayIso ? -1 : a.maNV.localeCompare(b.maNV));
  });

  return {
    version: CONFIG.VERSION,
    scope: "worker",
    month: targetMonth,
    counts: counts,
    users: enrichedUsers,
    workers: bundle.roster,
    staffRoster: sData.roster,
    entries: monthEntries
  };
}

function adminLookupHrByCode(actorMaNV, targetMaNV) {
  assertSuperAdmin(actorMaNV);
  var code = cleanCode(targetMaNV);
  if (!code) return null;

  var workerSS = openWorkerSS();
  var shHR = getSheetSafe(workerSS, CONFIG.GIDS.DU_LIEU_NHAN_SU, CONFIG.SHEETS.DU_LIEU_NHAN_SU);
  if (!shHR || shHR.getLastRow() < 6) return null;

  var found = shHR.getRange(6, 2, shHR.getLastRow() - 5, 1)
    .createTextFinder(code)
    .matchEntireCell(true)
    .findNext();
  if (!found) return null;

  var r = shHR.getRange(found.getRow(), 2, 1, 25).getDisplayValues()[0];
  return {
    maNV: cleanCode(r[0]),
    hoTen: String(r[2] || "").trim(),
    xuongPhong: String(r[7] || "").trim(),
    boPhan: String(r[8] || "").trim(),
    nhomLaoDong: String(r[9] || "").trim(),
    toNhom: String(r[11] || "").trim(),
    chucDanh: String(r[16] || "").trim(),
    viTri: String(r[17] || "").trim(),
    trangThai: String(r[23] || "Đang làm việc").trim()
  };
}

function toSheetRoleValue(role) {
  var info = normalizeRole(role);
  if (info.role === "admin") return "admin";
  if (info.role === "quanly") return "quanly";
  if (info.role === "leader") return "leader";
  if (info.role === "office") return "0";
  return "1";
}

function adminCreateUser(actorMaNV, payload) {
  assertSuperAdmin(actorMaNV);
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var code = cleanCode(payload && payload.maNV);
    var hoTen = String((payload && payload.hoTen) || "").trim();
    var roleVal = toSheetRoleValue(payload && payload.role);
    if (!code) throw new Error("Vui lòng nhập Mã nhân viên.");
    if (!/^\d+$/.test(code)) throw new Error("Mã nhân viên chỉ được bao gồm chữ số.");
    if (!hoTen) throw new Error("Vui lòng nhập Họ và tên.");

    var sh = getUserSheetDirect();
    var existing = readAllUsersFresh();
    for (var i = 0; i < existing.length; i++) {
      if (existing[i].maNV === code) {
        throw new Error("Mã nhân viên " + code + " đã tồn tại trong danh sách User!");
      }
    }

    var newRow = sh.getLastRow() + 1;
    sh.getRange(newRow, 1, 1, 3).setValues([[toNumberCode(code), hoTen, roleVal]]);
    SpreadsheetApp.flush();
    clearServerCache();

    return {
      maNV: code,
      hoTen: hoTen,
      role: normalizeRole(roleVal).role,
      message: "Đã cấp tài khoản " + code + " (" + hoTen + ") với quyền " + normalizeRole(roleVal).label + "."
    };
  } finally {
    lock.releaseLock();
  }
}

function adminUpdateUser(actorMaNV, payload) {
  assertSuperAdmin(actorMaNV);
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var oldCode = cleanCode(payload && (payload.oldMaNV || payload.maNV));
    var newCode = cleanCode(payload && payload.maNV);
    var hoTen = String((payload && payload.hoTen) || "").trim();
    var roleVal = toSheetRoleValue(payload && payload.role);
    if (!oldCode || !newCode || !hoTen) throw new Error("Thiếu Mã NV hoặc Họ tên.");
    if (!/^\d+$/.test(newCode)) throw new Error("Mã nhân viên chỉ được bao gồm chữ số.");

    if (oldCode === cleanCode(actorMaNV) && roleVal !== "admin") {
      throw new Error("Không thể tự hạ quyền Admin của chính tài khoản đang đăng nhập!");
    }

    var sh = getUserSheetDirect();
    var existing = readAllUsersFresh();
    var targetRow = -1;
    for (var i = 0; i < existing.length; i++) {
      if (existing[i].maNV === oldCode) targetRow = existing[i].rowIndex;
      else if (existing[i].maNV === newCode) {
        throw new Error("Mã nhân viên mới " + newCode + " bị trùng với tài khoản khác!");
      }
    }
    if (targetRow === -1) throw new Error("Không tìm thấy tài khoản " + oldCode + " trên Sheet User.");

    sh.getRange(targetRow, 1, 1, 3).setValues([[toNumberCode(newCode), hoTen, roleVal]]);
    SpreadsheetApp.flush();
    clearServerCache();

    return {
      maNV: newCode,
      hoTen: hoTen,
      role: normalizeRole(roleVal).role,
      message: "Đã cập nhật tài khoản " + newCode + " (" + hoTen + ") → " + normalizeRole(roleVal).label + "."
    };
  } finally {
    lock.releaseLock();
  }
}

function adminDeleteUser(actorMaNV, targetMaNV) {
  assertSuperAdmin(actorMaNV);
  var code = cleanCode(targetMaNV);
  if (!code) throw new Error("Thiếu mã nhân viên cần xóa.");
  if (code === cleanCode(actorMaNV)) {
    throw new Error("Không thể tự xóa tài khoản Admin đang đăng nhập!");
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var sh = getUserSheetDirect();
    var existing = readAllUsersFresh();
    var targetRow = -1;
    var targetName = "";
    for (var i = 0; i < existing.length; i++) {
      if (existing[i].maNV === code) {
        targetRow = existing[i].rowIndex;
        targetName = existing[i].hoTen;
        break;
      }
    }
    if (targetRow === -1) throw new Error("Không tìm thấy tài khoản " + code + ".");

    sh.deleteRow(targetRow);
    SpreadsheetApp.flush();
    clearServerCache();

    return { maNV: code, message: "Đã xóa tài khoản " + code + " (" + targetName + ") khỏi Sheet User." };
  } finally {
    lock.releaseLock();
  }
}

function adminAddWorkerToBC(actorMaNV, targetMaNV) {
  assertSuperAdmin(actorMaNV);
  var code = cleanCode(targetMaNV);
  if (!code) throw new Error("Vui lòng nhập Mã NV cần thêm vào BC CONG NHAN.");

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var workerSS = openWorkerSS();
    var shBC = getSheetSafe(workerSS, CONFIG.GIDS.BC_CONG_NHAN, CONFIG.SHEETS.BC_CONG_NHAN);
    if (!shBC) throw new Error("Không tìm thấy tab BC CONG NHAN.");

    var maxRead = Math.min(Math.max(shBC.getLastRow() - 16, 1), 200);
    var colAB = shBC.getRange(17, 1, maxRead, 2).getValues();
    var emptyRow = -1;
    for (var i = 0; i < colAB.length; i++) {
      var stt = colAB[i][0];
      var c = cleanCode(colAB[i][1]);
      if (c === code) {
        throw new Error("Công nhân " + code + " đã có mặt trong bảng BC CONG NHAN!");
      }
      if (emptyRow === -1 && !c && stt !== "" && !isNaN(Number(stt))) {
        emptyRow = i + 17;
      }
    }
    if (emptyRow === -1) throw new Error("Không còn dòng công thức trống sẵn trong BC CONG NHAN (17..216).");

    shBC.getRange(emptyRow, 2).setValue(toNumberCode(code));
    SpreadsheetApp.flush();
    clearServerCache();

    return { maNV: code, rowIndex: emptyRow, message: "Đã thêm công nhân " + code + " vào dòng " + emptyRow + " của BC CONG NHAN." };
  } finally {
    lock.releaseLock();
  }
}

function adminRemoveWorkerFromBC(actorMaNV, targetMaNV) {
  assertSuperAdmin(actorMaNV);
  var code = cleanCode(targetMaNV);
  if (!code) throw new Error("Thiếu Mã NV cần gỡ.");

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var workerSS = openWorkerSS();
    var shBC = getSheetSafe(workerSS, CONFIG.GIDS.BC_CONG_NHAN, CONFIG.SHEETS.BC_CONG_NHAN);
    if (!shBC) throw new Error("Không tìm thấy tab BC CONG NHAN.");

    var maxRead = Math.min(Math.max(shBC.getLastRow() - 16, 1), 200);
    var colB = shBC.getRange(17, 2, maxRead, 1).getValues();
    var targetRow = -1;
    for (var i = 0; i < colB.length; i++) {
      if (cleanCode(colB[i][0]) === code) {
        targetRow = i + 17;
        break;
      }
    }
    if (targetRow === -1) throw new Error("Không tìm thấy mã " + code + " trong BC CONG NHAN.");

    // Chỉ xóa ô Mã Số (cột B) để giữ nguyên toàn bộ công thức VLOOKUP & SUMIFS cho lần dùng sau
    shBC.getRange(targetRow, 2).clearContent();
    SpreadsheetApp.flush();
    clearServerCache();

    return { maNV: code, message: "Đã gỡ công nhân " + code + " khỏi danh sách BC CONG NHAN (giữ nguyên công thức)." };
  } finally {
    lock.releaseLock();
  }
}

function adminUpdateAttendanceRow(actorMaNV, payload) {
  assertSuperAdmin(actorMaNV);
  if (payload && payload.scope === "staff") {
    return adminUpdateStaffRow(payload);
  }
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var code = cleanCode(payload && payload.maNV);
    var dateObj = parseDateValue(payload && payload.ngay);
    if (!code || !dateObj) throw new Error("Thiếu Mã NV hoặc Ngày làm việc.");
    var iso = toIsoDate(dateObj);

    var workerSS = openWorkerSS();
    var shNC = getSheetSafe(workerSS, CONFIG.GIDS.NHAP_CONG, CONFIG.SHEETS.NHAP_CONG);
    if (!shNC) throw new Error("Không tìm thấy tab NHAP CONG.");

    var idxState = buildNhapCongRowIndexMap(shNC);
    var rowIdx = allocateRowFromIndex(shNC, idxState, code, dateObj, iso);

    var shiftKey = String((payload && payload.ca) || "CA1").toUpperCase();
    var shift = SHIFT_INDEX[shiftKey] || SHIFT_INDEX.CA1;
    var hc = parseNumber(payload && payload.gioHC);
    var tc = parseNumber(payload && payload.gioTC);
    var lv = String((payload && payload.leaveCode) || "").toUpperCase();

    var shiftVals = ["", "", "", "", "", "", "", ""];
    if (hc > 0) shiftVals[shift.hcOff] = hc;
    if (tc > 0) shiftVals[shift.tcOff] = tc;
    shNC.getRange(rowIdx, NC_COL.CA1_HC, 1, 8).setValues([shiftVals]);

    var leaveVals = ["", "", "", "", "", "", ""];
    if (lv && LEAVE_MAP[lv]) leaveVals[LEAVE_MAP[lv].off] = LEAVE_MAP[lv].hours;
    shNC.getRange(rowIdx, NC_COL.PHEP_NAM, 1, 7).setValues([leaveVals]);

    if (payload.duAn !== undefined) shNC.getRange(rowIdx, NC_COL.DU_AN).setValue(String(payload.duAn || "").trim());
    if (payload.ghiChu !== undefined) shNC.getRange(rowIdx, NC_COL.GHI_CHU).setValue(String(payload.ghiChu || "").trim());

    // [FIX v2.7] Đồng bộ luôn sang Sheet Tăng ca & Lý do (NHAP LIỆU) khi Admin nhập/sửa giờ TC
    if (tc > 0) {
      var bundleAdm = getRosterAndHrCached();
      var userMapAdm = getUsersCached();
      var hrAdm = bundleAdm.hrMap[code] || {};
      var empNameAdm = hrAdm.hoTen || (userMapAdm[code] ? userMapAdm[code].hoTen : code);
      var isSunAdm = dateObj.getDay() === 0;
      var defStart = payload.tuGio ? formatTimeCell(payload.tuGio) : (isSunAdm ? "07:30" : "16:30");
      var endHAdm = isSunAdm ? (7.5 + tc + (tc >= 5 ? 1 : 0)) : (16.5 + tc);
      var defEnd = payload.denGio ? formatTimeCell(payload.denGio) : (pad2(Math.floor(endHAdm) % 24) + ":" + pad2(Math.round((endHAdm - Math.floor(endHAdm)) * 60)));
      appendOrUpdateOtNhapLieuRows(dateObj, [{
        maNV: code,
        hoTen: empNameAdm,
        duAn: String(payload.duAn || "Chung").trim() || "Chung",
        costCenter: String(payload.costCenter || "Chung").trim() || "Chung",
        tuGio: defStart,
        denGio: defEnd,
        soGioTC: tc,
        noiDung: String(payload.ghiChu || "Tăng ca sản xuất").trim() || "Tăng ca sản xuất"
      }]);
    } else {
      clearOtNhapLieuRow(code, iso);
    }

    SpreadsheetApp.flush();
    invalidateDataCache();
    return { message: "Đã cập nhật ngày công " + toDisplayDate(dateObj) + " cho mã " + code + " (đồng bộ NHAP CONG + NHAP LIỆU)." };
  } finally {
    lock.releaseLock();
  }
}

function adminDeleteAttendanceRow(actorMaNV, targetMaNV, dateStr, scope) {
  assertSuperAdmin(actorMaNV);
  if (scope === "staff") {
    return adminDeleteStaffRow(targetMaNV, dateStr);
  }
  var code = cleanCode(targetMaNV);
  var dateObj = parseDateValue(dateStr);
  if (!code || !dateObj) throw new Error("Thiếu Mã NV hoặc Ngày cần xóa.");
  var iso = toIsoDate(dateObj);

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var workerSS = openWorkerSS();
    var shNC = getSheetSafe(workerSS, CONFIG.GIDS.NHAP_CONG, CONFIG.SHEETS.NHAP_CONG);
    if (!shNC) throw new Error("Không tìm thấy tab NHAP CONG.");

    var idxState = buildNhapCongRowIndexMap(shNC);
    var rowIdx = idxState.existing[code + "|" + iso];
    if (rowIdx) {
      // Chỉ xóa sạch các cột nhập liệu, KHÔNG đụng cột công thức!
      shNC.getRange(rowIdx, NC_COL.DU_AN).clearContent();
      shNC.getRange(rowIdx, NC_COL.CA1_HC, 1, 8).clearContent();
      shNC.getRange(rowIdx, NC_COL.PHEP_NAM, 1, 7).clearContent();
      shNC.getRange(rowIdx, NC_COL.PC_CA_DEM, 1, 4).clearContent();
    }

    // Xóa dòng tăng ca tương ứng trên NHAP LIỆU (Sheet Tăng ca & Lý do)
    clearOtNhapLieuRow(code, iso);

    SpreadsheetApp.flush();
    invalidateDataCache();
    return { message: "Đã xóa dữ liệu công & tăng ca ngày " + toDisplayDate(dateObj) + " của mã " + code + " (đồng bộ NHAP CONG + NHAP LIỆU)." };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Xóa chỉ các ô KHÔNG có công thức trong 1 cột (gom thành từng đoạn liên tiếp để chạy cực nhanh).
 */
function clearPlainCellsOnlyInCol(sh, startRow, colIdx, numRows) {
  if (numRows <= 0) return;
  var formulas = sh.getRange(startRow, colIdx, numRows, 1).getFormulas();
  var runStart = -1;
  for (var i = 0; i <= formulas.length; i++) {
    var hasFormula = (i < formulas.length) ? Boolean(formulas[i][0]) : true;
    if (!hasFormula && runStart === -1) {
      runStart = i;
    } else if (hasFormula && runStart !== -1) {
      sh.getRange(startRow + runStart, colIdx, i - runStart, 1).clearContent();
      runStart = -1;
    }
  }
}

/**
 * CHUYỂN THÁNG MỚI AN TOÀN 100% CÔNG THỨC (Chỉ dành cho Super Admin).
 */
function adminRolloverMonth(actorMaNV, payload) {
  assertSuperAdmin(actorMaNV);
  var p = payload || {};
  var targetStr = String(p.targetMonth || "").trim();
  var match = targetStr.match(/^(\d{4})-(\d{2})$/);
  if (!match) throw new Error("Tháng đích không hợp lệ (cần định dạng YYYY-MM, ví dụ 2026-12).");

  var year = parseInt(match[1], 10);
  var month = parseInt(match[2], 10);
  if (month < 1 || month > 12) throw new Error("Tháng đích phải nằm từ 01 đến 12.");

  var resetWorker = p.resetWorker !== false;
  var resetStaff = p.resetStaff !== false;
  var resetVanTay = Boolean(p.resetVanTay);
  var resetOtLog = Boolean(p.resetOtLog);

  if (!resetWorker && !resetStaff && !resetVanTay && !resetOtLog) {
    throw new Error("Vui lòng chọn ít nhất 1 bảng dữ liệu để chuyển tháng.");
  }

  var startDate = new Date(year, month - 1, 1);
  var prevMonthEnd = new Date(year, month - 1, 0);
  var monthLabel = pad2(month) + "/" + year;

  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var actions = [];
    var stats = {
      targetMonth: targetStr,
      workerRowsCleared: 0,
      staffTcRowsCleared: 0,
      staffNpRowsCleared: 0,
      vanTayRowsCleared: 0,
      otLogRowsCleared: 0
    };

    // 1. SHEET CÔNG NHÂN (BC CONG NHAN + NHAP CONG) — BẢO TOÀN 100% CÔNG THỨC
    if (resetWorker) {
      var workerSS = openWorkerSS();
      var shBC = getSheetSafe(workerSS, CONFIG.GIDS.BC_CONG_NHAN, CONFIG.SHEETS.BC_CONG_NHAN);
      if (shBC) {
        shBC.getRange("K8").setValue(startDate);
        shBC.getRange("A5").setValue("THÁNG " + monthLabel);
      }

      var shNC = getSheetSafe(workerSS, CONFIG.GIDS.NHAP_CONG, CONFIG.SHEETS.NHAP_CONG);
      if (shNC) {
        shNC.getRange("M4").setValue(startDate);
        shNC.getRange("T4").setValue(prevMonthEnd);

        var maxNC = shNC.getLastRow();
        var lastDataRow = 4;
        if (maxNC >= 5) {
          var colD = shNC.getRange(5, NC_COL.MA_NV, maxNC - 4, 1).getValues();
          var colQ = shNC.getRange(5, NC_COL.NGAY_LAM, maxNC - 4, 1).getValues();
          for (var r = colD.length - 1; r >= 0; r--) {
            if (cleanCode(colD[r][0]) !== "" || colQ[r][0] !== "") {
              lastDataRow = r + 5;
              break;
            }
          }
        }

        if (lastDataRow >= 5) {
          var nRows = lastDataRow - 4;
          shNC.getRange(5, NC_COL.MA_NV, nRows, 1).clearContent();
          shNC.getRange(5, NC_COL.NGAY_LAM, nRows, 1).clearContent();
          shNC.getRange(5, NC_COL.DU_AN, nRows, 1).clearContent();
          shNC.getRange(5, NC_COL.CA1_HC, nRows, 8).clearContent();
          shNC.getRange(5, NC_COL.PHEP_NAM, nRows, 7).clearContent();
          shNC.getRange(5, NC_COL.PC_CA_DEM, nRows, 4).clearContent();
          stats.workerRowsCleared = nRows;
        }
      }
      actions.push("Công nhân (BC CONG NHAN → " + monthLabel + ", xóa " + stats.workerRowsCleared + " dòng nhập NHAP CONG)");
    }

    // 2. SHEET NHÂN VIÊN VĂN PHÒNG (TANG CA + NGHI PHEP-KL) — BẢO TOÀN 100% CÔNG THỨC
    if (resetStaff) {
      var staffSS = openStaffSS();
      var shTC = getSheetSafe(staffSS, CONFIG.GIDS.STAFF_TANG_CA, CONFIG.SHEETS.STAFF_TANG_CA);
      if (shTC) {
        shTC.getRange("K6").setValue(startDate);
        var maxTC = Math.min(Math.max(shTC.getLastRow(), 12), 250);
        if (maxTC >= 12) {
          shTC.getRange(12, 11, maxTC - 11, 31).clearContent();
          stats.staffTcRowsCleared = maxTC - 11;
        }
      }

      var shNP = getSheetSafe(staffSS, CONFIG.GIDS.STAFF_NGHI_PHEP, CONFIG.SHEETS.STAFF_NGHI_PHEP);
      if (shNP) {
        shNP.getRange("K6").setValue(startDate);
        var maxNP = Math.min(Math.max(shNP.getLastRow(), 12), 250);
        if (maxNP >= 12) {
          shNP.getRange(12, 11, maxNP - 11, 31).clearContent();
          stats.staffNpRowsCleared = maxNP - 11;
        }
      }
      actions.push("Nhân viên VP (TANG CA & NGHI PHEP-KL → " + monthLabel + ", xóa vùng ngày K12:AO)");
    }

    // 3. TAB VAN TAY (Tùy chọn)
    if (resetVanTay) {
      var workerSS2 = openWorkerSS();
      var shVT = getSheetSafe(workerSS2, CONFIG.GIDS.VAN_TAY, CONFIG.SHEETS.VAN_TAY);
      if (shVT && shVT.getLastRow() >= 3) {
        var maxVT = shVT.getLastRow();
        var colC = shVT.getRange(3, 3, maxVT - 2, 1).getValues();
        var lastPopVT = 2;
        for (var v = colC.length - 1; v >= 0; v--) {
          if (colC[v][0] !== "") {
            lastPopVT = v + 3;
            break;
          }
        }
        if (lastPopVT >= 3) {
          shVT.getRange(3, 3, lastPopVT - 2, 10).clearContent();
          stats.vanTayRowsCleared = lastPopVT - 2;
        }
      }
      actions.push("Vân tay (xóa " + stats.vanTayRowsCleared + " dòng C3:L, giữ nguyên công thức A:B)");
    }

    // 4. SHEET TĂNG CA & LÝ DO — NHAP LIỆU (Tùy chọn)
    if (resetOtLog) {
      var shOT = getOtNhapLieuSheet();
      if (shOT) {
        var lastPopOT = findLastPopulatedOtRow(shOT);
        if (lastPopOT >= 2) {
          var nOT = lastPopOT - 1;
          shOT.getRange(2, 1, nOT, 3).clearContent();
          clearPlainCellsOnlyInCol(shOT, 2, 4, nOT);
          shOT.getRange(2, 5, nOT, 7).clearContent();
          clearPlainCellsOnlyInCol(shOT, 2, 12, nOT);
          stats.otLogRowsCleared = nOT;
        }
      }
      actions.push("Nhật ký Tăng ca NHAP LIỆU (xóa " + stats.otLogRowsCleared + " dòng, bảo toàn công thức)");
    }

    SpreadsheetApp.flush();
    clearServerCache();

    return {
      ok: true,
      targetMonth: targetStr,
      monthLabel: monthLabel,
      stats: stats,
      actions: actions,
      message: "Đã chuyển sang kỳ công Tháng " + monthLabel + " thành công (bảo toàn 100% công thức): " + actions.join(" • ")
    };
  } finally {
    lock.releaseLock();
  }
}

// ============================================================================
// 10. KHỐI NHÂN VIÊN VĂN PHÒNG (SHEET TANG CA + NGHI PHEP-KL + NHAP LIỆU)
// ============================================================================

function getStaffDataCached() {
  var cached = cacheGetJson("v23_staff_data");
  if (cached) return cached;

  var ss = openStaffSS();
  var shTC = getSheetSafe(ss, CONFIG.GIDS.STAFF_TANG_CA, CONFIG.SHEETS.STAFF_TANG_CA);
  var shNP = getSheetSafe(ss, CONFIG.GIDS.STAFF_NGHI_PHEP, CONFIG.SHEETS.STAFF_NGHI_PHEP);
  var userMap = getUsersCached();
  var bundle = getRosterAndHrCached();

  var roster = [];
  var entries = [];
  var monthKey = parseMonthParam("").key;

  if (shTC) {
    var maxRow = Math.min(Math.max(shTC.getLastRow(), 12), 200);
    var tcVals = shTC.getRange(7, 1, maxRow - 6, 45).getValues();
    var dateRow = tcVals[0];
    var dayDates = [];
    var primaryMonth = "";

    for (var c = 10; c <= 40; c++) {
      var dObj = parseDateValue(dateRow[c]);
      var iso = dObj ? toIsoDate(dObj) : "";
      if (iso && !primaryMonth) primaryMonth = iso.substring(0, 7);
      dayDates.push({ colOff: c, iso: iso, day: dObj ? dObj.getDate() : 0, sun: dObj ? (dObj.getDay() === 0 ? 1 : 0) : 0 });
    }
    if (primaryMonth) monthKey = primaryMonth;

    var leaveMap = {};
    if (shNP) {
      var npMax = Math.min(Math.max(shNP.getLastRow(), 12), 200);
      var npVals = shNP.getRange(7, 1, npMax - 6, 41).getValues();
      var npDateRow = npVals[0];
      var npDates = [];
      for (var nc = 10; nc <= 40; nc++) {
        var nd = parseDateValue(npDateRow[nc]);
        npDates.push(nd ? toIsoDate(nd) : "");
      }
      for (var nr = 5; nr < npVals.length; nr++) {
        var npCode = cleanCode(npVals[nr][1]);
        if (!npCode) continue;
        for (var dIdx = 0; dIdx < npDates.length; dIdx++) {
          var lIso = npDates[dIdx];
          if (!lIso || lIso.indexOf(monthKey) !== 0) continue;
          var rawLv = npVals[nr][10 + dIdx];
          var lvHours = parseNumber(rawLv);
          var lvStr = String(rawLv || "").trim().toUpperCase();
          if (lvHours > 0 || (lvStr && lvStr !== "-" && lvStr !== "#ERROR!")) {
            leaveMap[npCode + "|" + lIso] = lvHours > 0 ? lvHours : (lvStr === "P" ? 4 : 8);
          }
        }
      }
    }

    var seen = {};
    for (var r = 5; r < tcVals.length; r++) {
      var row = tcVals[r];
      var code = cleanCode(row[1]);
      if (!code || seen[code]) continue;

      var rawName = String(row[2] || "").trim();
      var usr = userMap[code] || null;
      var isErrName = (!rawName || rawName === "#ERROR!" || rawName === "#N/A");
      if (isErrName && !usr) continue;

      seen[code] = true;
      var hr = bundle.hrMap[code] || {};
      var empName = (!isErrName ? rawName : "") || hr.hoTen || (usr ? usr.hoTen : code);
      var rawDept = String(row[3] || "").trim();
      var dept = (rawDept && rawDept !== "#ERROR!" && rawDept !== "#N/A") ? rawDept : (hr.xuongPhong || "PHÒNG KHO VẬN");

      roster.push({
        maNV: code,
        hoTen: empName,
        xuongPhong: dept,
        boPhan: hr.boPhan || "VĂN PHÒNG",
        toNhom: hr.toNhom || "VĂN PHÒNG KHO",
        viTri: hr.viTri || "Nhân viên kho",
        chucDanh: hr.chucDanh || "Nhân viên",
        ngayVao: hr.ngayVao || "",
        ngayChinhThuc: hr.ngayChinhThuc || "",
        loaiHopDong: "Chính thức",
        trangThai: hr.trangThai || "Đang làm việc",
        role: usr ? usr.role : "office",
        roleLabel: usr ? usr.roleLabel : "Nhân viên văn phòng"
      });

      for (var dc = 0; dc < dayDates.length; dc++) {
        var dd = dayDates[dc];
        if (!dd.iso || dd.iso.indexOf(monthKey) !== 0) continue;
        var tcHours = round2(parseNumber(row[dd.colOff]));
        var lvHours2 = parseNumber(leaveMap[code + "|" + dd.iso] || 0);
        if (tcHours > 0 || lvHours2 > 0) {
          entries.push({
            m: code,
            n: empName,
            d: dd.iso,
            day: dd.day,
            sun: dd.sun,
            tc: tcHours,
            lv: lvHours2
          });
        }
      }
    }

    Object.keys(userMap).forEach(function (uCode) {
      var uObj = userMap[uCode];
      if (seen[uCode] || uObj.role !== "office") return;
      seen[uCode] = true;
      var hr2 = bundle.hrMap[uCode] || {};
      roster.push({
        maNV: uCode,
        hoTen: hr2.hoTen || uObj.hoTen || uCode,
        xuongPhong: hr2.xuongPhong || "PHÒNG KHO VẬN",
        boPhan: hr2.boPhan || "VĂN PHÒNG",
        toNhom: hr2.toNhom || "VĂN PHÒNG KHO",
        viTri: hr2.viTri || "Nhân viên kho",
        chucDanh: hr2.chucDanh || "Nhân viên",
        ngayVao: hr2.ngayVao || "",
        ngayChinhThuc: hr2.ngayChinhThuc || "",
        loaiHopDong: "Chính thức",
        trangThai: hr2.trangThai || "Đang làm việc",
        role: "office",
        roleLabel: "Nhân viên văn phòng"
      });
    });
  }

  var result = { monthKey: monthKey, roster: roster, entries: entries };
  cachePutJson("v23_staff_data", result, CONFIG.CACHE_TTL_DATA);
  return result;
}

function findOrCreateStaffMatrixRow(sh, code, empName, withSummaryFormulas) {
  var maxRow = Math.min(Math.max(sh.getLastRow(), 12), 250);
  var colB = sh.getRange(12, 2, maxRow - 11, 1).getValues();
  var firstEmptyRow = -1;
  for (var i = 0; i < colB.length; i++) {
    var cellCode = cleanCode(colB[i][0]);
    if (cellCode === code) return i + 12;
    if (firstEmptyRow === -1 && !cellCode) firstEmptyRow = i + 12;
  }

  var newRow = (firstEmptyRow !== -1) ? firstEmptyRow : (maxRow + 1);
  sh.getRange(newRow, 2).setValue(toNumberCode(code));
  if (!sh.getRange(newRow, 3).getFormula()) {
    sh.getRange(newRow, 3).setValue(empName || code);
  }
  if (!sh.getRange(newRow, 4).getFormula()) {
    sh.getRange(newRow, 4).setValue("PHÒNG KHO VẬN");
  }
  if (withSummaryFormulas && !sh.getRange(newRow, 42).getFormula()) {
    sh.getRange(newRow, 42, 1, 3).setFormulas([[
      "=SUM(K" + newRow + ":AO" + newRow + ")-AQ" + newRow,
      "=SUMIFS(K" + newRow + ":AO" + newRow + ";$K$9:$AO$9;\"CN\")",
      "=AP" + newRow + "+AQ" + newRow
    ]]);
  }
  return newRow;
}

function findStaffDateCol(sh, dateObj) {
  var targetIso = toIsoDate(dateObj);
  var targetDay = dateObj.getDate();
  var headerDates = sh.getRange(7, 11, 2, 31).getValues();
  for (var i = 0; i < 31; i++) {
    var dIso = toIsoDate(headerDates[0][i]);
    if (dIso === targetIso) return 11 + i;
  }
  for (var j = 0; j < 31; j++) {
    if (Number(headerDates[1][j]) === targetDay) return 11 + j;
  }
  throw new Error("Không tìm thấy cột ngày " + toDisplayDate(dateObj) + " trên bảng chấm công Nhân viên.");
}

function submitStaffLeave(payload) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var dateObj = parseDateValue(payload && payload.ngay);
    if (!dateObj) throw new Error("Thiếu ngày nghỉ.");
    var codes = Array.isArray(payload.maNVs) && payload.maNVs.length ? payload.maNVs : (payload.maNV ? [payload.maNV] : []);
    if (!codes.length) throw new Error("Vui lòng chọn ít nhất 1 nhân viên.");

    var leaveCode = String(payload.leaveCode || "PP").trim().toUpperCase();
    var hours = leaveCode === "P" ? 4 : (leaveCode === "CLEAR" ? 0 : (parseNumber(payload.soGioCong) || 8));

    var ss = openStaffSS();
    var shNP = getSheetSafe(ss, CONFIG.GIDS.STAFF_NGHI_PHEP, CONFIG.SHEETS.STAFF_NGHI_PHEP);
    if (!shNP) throw new Error("Không tìm thấy tab NGHI PHEP-KL.");

    var colIdx = findStaffDateCol(shNP, dateObj);
    var userMap = getUsersCached();
    var updated = 0;

    for (var i = 0; i < codes.length; i++) {
      var code = cleanCode(codes[i]);
      if (!code) continue;
      var empName = userMap[code] ? userMap[code].hoTen : code;
      var rowIdx = findOrCreateStaffMatrixRow(shNP, code, empName, false);
      shNP.getRange(rowIdx, colIdx).setValue(hours > 0 ? hours : "");
      updated++;
    }

    SpreadsheetApp.flush();
    invalidateDataCache();
    return {
      updated: updated,
      ngay: toDisplayDate(dateObj),
      message: hours > 0
        ? ("Đã ghi nhận nghỉ (" + hours + "h) vào NGHI PHEP-KL cho " + updated + " nhân viên (ngày " + toDisplayDate(dateObj) + ").")
        : ("Đã xóa ghi nhận nghỉ ngày " + toDisplayDate(dateObj) + " cho " + updated + " nhân viên.")
    };
  } finally {
    lock.releaseLock();
  }
}

function submitStaffOvertime(payload) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var dateObj = parseDateValue(payload && payload.ngay);
    if (!dateObj) throw new Error("Thiếu ngày tăng ca.");
    var codes = Array.isArray(payload.maNVs) && payload.maNVs.length ? payload.maNVs : (payload.maNV ? [payload.maNV] : []);
    if (!codes.length) throw new Error("Vui lòng chọn ít nhất 1 nhân viên.");

    var tuGio = formatTimeCell(payload.tuGio || "17:00");
    var denGio = formatTimeCell(payload.denGio || "19:00");
    var soGioTC = payload.soGioTC ? parseNumber(payload.soGioTC) : calcHoursFromTimes(tuGio, denGio, dateObj.getDay() === 0);
    if (soGioTC <= 0) throw new Error("Khung giờ tăng ca không hợp lệ.");

    var duAn = String(payload.duAn || "Chung").trim() || "Chung";
    var costCenter = String(payload.costCenter || "Chung").trim() || "Chung";
    var noiDung = String(payload.noiDung || "").trim();
    if (!noiDung) throw new Error("Vui lòng nhập nội dung công việc tăng ca.");

    var ss = openStaffSS();
    var shTC = getSheetSafe(ss, CONFIG.GIDS.STAFF_TANG_CA, CONFIG.SHEETS.STAFF_TANG_CA);
    if (!shTC) throw new Error("Không tìm thấy tab TANG CA.");

    var colIdx = findStaffDateCol(shTC, dateObj);
    var userMap = getUsersCached();
    var bundle = getRosterAndHrCached();
    var otItems = [];
    var updated = 0;

    for (var i = 0; i < codes.length; i++) {
      var code = cleanCode(codes[i]);
      if (!code) continue;
      var hr = bundle.hrMap[code] || {};
      var usr = userMap[code] || {};
      var empName = hr.hoTen || usr.hoTen || code;

      var rowIdx = findOrCreateStaffMatrixRow(shTC, code, empName, true);
      shTC.getRange(rowIdx, colIdx).setValue(soGioTC);

      otItems.push({
        maNV: code,
        hoTen: empName,
        duAn: duAn,
        costCenter: costCenter,
        tuGio: tuGio,
        denGio: denGio,
        soGioTC: soGioTC,
        noiDung: noiDung
      });
      updated++;
    }

    appendOrUpdateOtNhapLieuRows(dateObj, otItems);

    SpreadsheetApp.flush();
    invalidateDataCache();
    return {
      updated: updated,
      soGioTC: soGioTC,
      ngay: toDisplayDate(dateObj),
      message: "Đã đăng ký tăng ca " + soGioTC + "h cho " + updated + " nhân viên (đồng bộ TANG CA + NHAP LIỆU)."
    };
  } finally {
    lock.releaseLock();
  }
}

function buildStaffWorkerHistory(code, monthKey, sData, sLogs) {
  var logByDate = {};
  sLogs.forEach(function (lg) {
    if (lg.m === code && lg.d.indexOf(monthKey) === 0) logByDate[lg.d] = lg;
  });

  var items = [];
  var totalTC = 0, totalThuong = 0, totalCN = 0, totalLeaveH = 0;

  sData.entries.forEach(function (e) {
    if (e.m !== code || e.d.indexOf(monthKey) !== 0) return;
    var lg = logByDate[e.d] || null;
    if (e.tc > 0) {
      totalTC += e.tc;
      if (e.sun) totalCN += e.tc; else totalThuong += e.tc;
    }
    if (e.lv > 0) totalLeaveH += e.lv;

    items.push({
      ngayIso: e.d,
      ngay: toDisplayDate(e.d),
      thu: getWeekdayVi(e.d),
      isSunday: Boolean(e.sun),
      ca: "VP",
      gioHC: 0,
      gioTC: e.tc,
      leaveCode: e.lv > 0 ? (e.lv >= 8 ? "PP (8h)" : "P (" + e.lv + "h)") : "",
      tuGio: lg ? lg.s : "",
      denGio: lg ? lg.e : "",
      duAn: (lg && lg.pj) || "",
      noiDung: (lg && lg.rs) || "",
      handkey: ""
    });
  });

  items.sort(function (a, b) { return a.ngayIso < b.ngayIso ? 1 : (a.ngayIso > b.ngayIso ? -1 : 0); });
  return {
    month: monthKey,
    tongGioHC: 0,
    tongNgayCong: round2(totalLeaveH / 8),
    tongGioTC: round2(totalTC),
    tongTCThuong: round2(totalThuong),
    tongTCCN: round2(totalCN),
    tongGioNghi: round2(totalLeaveH),
    items: items
  };
}

function buildStaffDashboardData(sData, sLogs, defaultMonth) {
  var logLookup = {};
  sLogs.forEach(function (lg) { logLookup[lg.m + "|" + lg.d] = lg; });

  var todayIso = toIsoDate(new Date());
  var todayCC = 0, todayTC = 0, latestDateIso = "";
  var logs = [];

  sData.entries.forEach(function (e) {
    if (e.d > latestDateIso) latestDateIso = e.d;
    var lg = logLookup[e.m + "|" + e.d] || null;
    if (e.lv > 0) {
      if (e.d === todayIso) todayCC++;
      logs.push({
        ngayIso: e.d, ngay: toDisplayDate(e.d), maNV: e.m, hoTen: e.n,
        loai: "Nghỉ phép", chiTiet: "Nghỉ " + e.lv + "h", ghiChu: "NGHI PHEP-KL"
      });
    }
    if (e.tc > 0) {
      if (e.d === todayIso) todayTC++;
      logs.push({
        ngayIso: e.d, ngay: toDisplayDate(e.d), maNV: e.m, hoTen: e.n,
        loai: "Tăng Ca",
        chiTiet: (lg && lg.s && lg.e) ? (lg.s + "–" + lg.e + " (" + e.tc + "h)") : ("VP • +" + e.tc + "h"),
        ghiChu: (lg && lg.rs) ? lg.rs : "Tăng ca Khối Văn phòng"
      });
    }
  });

  var latestCC = 0, latestTC = 0;
  if (latestDateIso) {
    logs.forEach(function (l) {
      if (l.ngayIso !== latestDateIso) return;
      if (l.loai === "Tăng Ca") latestTC++; else latestCC++;
    });
  }
  logs.sort(function (a, b) { return a.ngayIso < b.ngayIso ? 1 : (a.ngayIso > b.ngayIso ? -1 : 0); });

  return {
    scope: "staff",
    defaultMonth: defaultMonth,
    stats: {
      todayIso: todayIso, todayCC: todayCC, todayTC: todayTC,
      latestDateDisplay: latestDateIso ? toDisplayDate(latestDateIso) : "",
      latestCC: latestCC, latestTC: latestTC,
      totalWorkers: sData.roster.length, activeWorkers: sData.roster.length
    },
    workers: sData.roster,
    logs: logs.slice(0, 600)
  };
}

function buildStaffMonthlyMatrix(sData, sLogs, monthKey) {
  var m = parseMonthParam(monthKey);
  var daysInMonth = new Date(m.year, m.month, 0).getDate();
  var logLookup = {};
  sLogs.forEach(function (lg) {
    if (lg.d.indexOf(m.key) === 0) logLookup[lg.m + "|" + lg.d] = lg;
  });

  var empMap = {};
  var ordered = sData.roster.map(function (w) {
    var obj = {
      maNV: w.maNV, hoTen: w.hoTen, xuongPhong: w.xuongPhong, boPhan: w.boPhan,
      toNhom: w.toNhom, viTri: w.viTri, trangThai: w.trangThai,
      days: {}, tongGioHC: 0, tongNgayCong: 0, tongTCThuong: 0, tongTCCN: 0,
      tongGioTC: 0, gioPhep: 0, gioKhongLuong: 0, congCom: 0, otDetails: []
    };
    empMap[w.maNV] = obj;
    return obj;
  });

  sData.entries.forEach(function (e) {
    if (e.d.indexOf(m.key) !== 0) return;
    var emp = empMap[e.m];
    if (!emp) return;
    var lg = logLookup[e.m + "|" + e.d] || null;
    var dayKey = String(e.day);
    emp.days[dayKey] = {
      hc: 0,
      tc: e.tc,
      leave: e.lv > 0 ? (e.lv >= 8 ? "P8" : "P" + e.lv) : "",
      ca: "VP",
      handkey: "",
      reason: (lg && lg.rs) || "",
      tuGio: lg ? lg.s : "",
      denGio: lg ? lg.e : ""
    };
    if (e.lv > 0) emp.gioPhep = round2(emp.gioPhep + e.lv);
    if (e.tc > 0) {
      emp.tongGioTC = round2(emp.tongGioTC + e.tc);
      if (e.sun) emp.tongTCCN = round2(emp.tongTCCN + e.tc);
      else emp.tongTCThuong = round2(emp.tongTCThuong + e.tc);
      emp.otDetails.push({
        ngay: toDisplayDate(e.d), ngayIso: e.d, thu: getWeekdayVi(e.d),
        isSunday: Boolean(e.sun), ca: "VP", tuGio: lg ? lg.s : "", denGio: lg ? lg.e : "",
        soGio: e.tc, noiDung: (lg && lg.rs) || "Tăng ca Khối Văn phòng"
      });
    }
  });

  var sumLeaveDays = 0, sumGioTC = 0, countActive = 0, countGe40 = 0;
  ordered.forEach(function (e) {
    e.tongNgayCong = round2(Math.max(0, 26 - e.gioPhep / 8));
    sumLeaveDays = round2(sumLeaveDays + e.tongNgayCong);
    sumGioTC = round2(sumGioTC + e.tongGioTC);
    if (e.tongGioTC > 0 || e.gioPhep > 0) countActive++;
    if (e.tongGioTC >= 40) countGe40++;
  });

  return {
    scope: "staff", month: m.key, year: m.year, monthNum: m.month, daysInMonth: daysInMonth,
    summary: { tongNgayCong: sumLeaveDays, tongGioTC: sumGioTC, soNvCoCong: countActive, soNvTren40h: countGe40 },
    employees: ordered
  };
}

function getStaffDailyOTForm(dateStr, mode, requesterMaNV) {
  var dateObj = parseDateValue(dateStr);
  if (!dateObj) throw new Error("Ngày không hợp lệ.");
  var iso = toIsoDate(dateObj);
  var displayDate = toDisplayDate(dateObj);
  var filterSingle = String(mode || "all").toLowerCase() === "single" ? cleanCode(requesterMaNV) : "";

  var sData = getStaffDataCached();
  var staffSet = {};
  var staffNameMap = {};
  sData.roster.forEach(function (s) { staffSet[s.maNV] = true; staffNameMap[s.maNV] = s.hoTen; });
  var sLogs = getStaffLogCached();
  var rows = [];
  var seen = {};

  // Duyệt từ cuối lên đầu để tránh trùng dòng nếu NHAP LIỆU có 2 dòng cùng mã NV + ngày (ưu tiên dòng mới nhất)
  for (var idx = sLogs.length - 1; idx >= 0; idx--) {
    var lg = sLogs[idx];
    if (lg.d !== iso) continue;
    if (filterSingle && lg.m !== filterSingle) continue;
    if (seen[lg.m]) continue;
    // [FIX v2.6] Chỉ lấy đúng Nhân viên VP thuộc danh sách Khối Nhân viên
    if (!filterSingle && !staffSet[lg.m]) continue;
    seen[lg.m] = true;
    rows.push({
      logRowIndex: lg.ri, maNV: lg.m, hoTen: lg.n || staffNameMap[lg.m] || lg.m, project: lg.pj, costCenter: lg.cc,
      ngayIso: iso, ngay: displayDate, ca: "VP",
      propFrom: lg.ps || lg.s || "17:00", propTo: lg.pe || lg.e || "19:00",
      actFrom: lg.s || lg.ps || "17:00", actTo: lg.e || lg.pe || "19:00",
      totalHours: lg.h, nightShift: Boolean(lg.ns), reason: lg.rs || "Tăng ca văn phòng"
    });
  }
  rows.reverse();

  sData.entries.forEach(function (e) {
    if (e.d !== iso || e.tc <= 0 || seen[e.m]) return;
    if (filterSingle && e.m !== filterSingle) return;
    var defaultStart = e.sun ? "07:30" : "17:00";
    var endH = e.sun ? (7.5 + e.tc + (e.tc >= 5 ? 1 : 0)) : (17 + e.tc);
    var defaultEnd = pad2(Math.floor(endH) % 24) + ":" + pad2(Math.round((endH - Math.floor(endH)) * 60));
    rows.push({
      logRowIndex: 0, maNV: e.m, hoTen: e.n, project: "Chung", costCenter: "Chung",
      ngayIso: iso, ngay: displayDate, ca: "VP", propFrom: defaultStart, propTo: defaultEnd,
      actFrom: defaultStart, actTo: defaultEnd, totalHours: e.tc, nightShift: false, reason: "Tăng ca Khối Văn phòng"
    });
  });

  return { ngayIso: iso, ngay: displayDate, rows: rows };
}

function saveStaffDailyOTAdjustments(dateStr, rows) {
  var dateObj = parseDateValue(dateStr);
  if (!dateObj || !Array.isArray(rows) || !rows.length) return { updated: 0 };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var ss = openStaffSS();
    var shTC = getSheetSafe(ss, CONFIG.GIDS.STAFF_TANG_CA, CONFIG.SHEETS.STAFF_TANG_CA);
    var colIdx = findStaffDateCol(shTC, dateObj);
    var otItems = [];
    var updated = 0;

    rows.forEach(function (r) {
      var code = cleanCode(r.maNV);
      if (!code) return;
      var hours = parseNumber(r.totalHours);
      var rowIdx = findOrCreateStaffMatrixRow(shTC, code, r.hoTen, true);
      shTC.getRange(rowIdx, colIdx).setValue(hours > 0 ? hours : "");

      otItems.push({
        logRowIndex: r.logRowIndex,
        maNV: code,
        hoTen: r.hoTen || code,
        duAn: r.project || "Chung",
        costCenter: r.costCenter || "Chung",
        propFrom: r.propFrom || r.actFrom || "17:00",
        propTo: r.propTo || r.actTo || "19:00",
        actFrom: r.actFrom || r.propFrom || "17:00",
        actTo: r.actTo || r.propTo || "19:00",
        soGioTC: hours,
        noiDung: r.reason || ""
      });
      updated++;
    });

    appendOrUpdateOtNhapLieuRows(dateObj, otItems);
    SpreadsheetApp.flush();
    invalidateDataCache();
    return { updated: updated };
  } finally {
    lock.releaseLock();
  }
}

function getStaffPersonalOTForm(maNV, monthStr) {
  var code = cleanCode(maNV);
  var m = parseMonthParam(monthStr);
  var sData = getStaffDataCached();
  var hist = buildStaffWorkerHistory(code, m.key, sData, getStaffLogCached());
  var profile = getWorkerProfile(code, "staff");

  var rows = [];
  for (var i = hist.items.length - 1; i >= 0; i--) {
    var it = hist.items[i];
    if (it.gioTC <= 0) continue;
    var defaultStart = it.tuGio || (it.isSunday ? "07:30" : "17:00");
    var endH = it.isSunday ? (7.5 + it.gioTC + (it.gioTC >= 5 ? 1 : 0)) : (17 + it.gioTC);
    var defaultEnd = it.denGio || (pad2(Math.floor(endH) % 24) + ":" + pad2(Math.round((endH - Math.floor(endH)) * 60)));
    rows.push({
      ngayIso: it.ngayIso, ngay: it.ngay, thu: it.thu, isSunday: it.isSunday, ca: "VP",
      noiDung: it.noiDung || "Tăng ca Khối Văn phòng", tuGio: defaultStart, denGio: defaultEnd,
      gioThuong: it.isSunday ? 0 : it.gioTC, gioCN: it.isSunday ? it.gioTC : 0
    });
  }
  return { month: m.key, monthNum: pad2(m.month), year: String(m.year), employee: profile, rows: rows };
}

function saveStaffPersonalOTAdjustments(maNV, monthStr, rows) {
  var code = cleanCode(maNV);
  if (!code || !Array.isArray(rows) || !rows.length) return { updated: 0 };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var ss = openStaffSS();
    var shTC = getSheetSafe(ss, CONFIG.GIDS.STAFF_TANG_CA, CONFIG.SHEETS.STAFF_TANG_CA);
    var userMap = getUsersCached();
    var empName = userMap[code] ? userMap[code].hoTen : code;
    var rowIdx = findOrCreateStaffMatrixRow(shTC, code, empName, true);
    var updated = 0;

    rows.forEach(function (r) {
      var dObj = parseDateValue(r.ngayIso || r.ngay);
      if (!dObj) return;
      var hours = round2(parseNumber(r.gioThuong) + parseNumber(r.gioCN));
      var colIdx = findStaffDateCol(shTC, dObj);
      shTC.getRange(rowIdx, colIdx).setValue(hours > 0 ? hours : "");
      appendOrUpdateOtNhapLieuRows(dObj, [{
        maNV: code, hoTen: empName,
        tuGio: r.tuGio || "17:00", denGio: r.denGio || "19:00",
        soGioTC: hours, noiDung: r.noiDung || ""
      }]);
      updated++;
    });
    SpreadsheetApp.flush();
    invalidateDataCache();
    return { updated: updated };
  } finally {
    lock.releaseLock();
  }
}

function adminUpdateStaffRow(payload) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var code = cleanCode(payload && payload.maNV);
    var dateObj = parseDateValue(payload && payload.ngay);
    if (!code || !dateObj) throw new Error("Thiếu Mã NV hoặc Ngày.");

    var ss = openStaffSS();
    var shTC = getSheetSafe(ss, CONFIG.GIDS.STAFF_TANG_CA, CONFIG.SHEETS.STAFF_TANG_CA);
    var shNP = getSheetSafe(ss, CONFIG.GIDS.STAFF_NGHI_PHEP, CONFIG.SHEETS.STAFF_NGHI_PHEP);
    var userMap = getUsersCached();
    var empName = userMap[code] ? userMap[code].hoTen : code;

    var tcHours = parseNumber(payload.gioTC);
    var lvCode = String(payload.leaveCode || "").toUpperCase();
    var lvHours = lvCode === "P" ? 4 : (lvCode ? 8 : 0);

    if (shTC) {
      var tcRow = findOrCreateStaffMatrixRow(shTC, code, empName, true);
      var tcCol = findStaffDateCol(shTC, dateObj);
      shTC.getRange(tcRow, tcCol).setValue(tcHours > 0 ? tcHours : "");
    }
    if (shNP) {
      var npRow = findOrCreateStaffMatrixRow(shNP, code, empName, false);
      var npCol = findStaffDateCol(shNP, dateObj);
      shNP.getRange(npRow, npCol).setValue(lvHours > 0 ? lvHours : "");
    }

    // [FIX v2.7] Đồng bộ luôn sang Sheet Tăng ca & Lý do (NHAP LIỆU) khi Admin nhập/sửa giờ TC cho Nhân viên VP
    var isoStaff = toIsoDate(dateObj);
    if (tcHours > 0) {
      var isSunSt = dateObj.getDay() === 0;
      var defStStart = payload.tuGio ? formatTimeCell(payload.tuGio) : (isSunSt ? "07:30" : "17:00");
      var endHSt = isSunSt ? (7.5 + tcHours + (tcHours >= 5 ? 1 : 0)) : (17 + tcHours);
      var defStEnd = payload.denGio ? formatTimeCell(payload.denGio) : (pad2(Math.floor(endHSt) % 24) + ":" + pad2(Math.round((endHSt - Math.floor(endHSt)) * 60)));
      appendOrUpdateOtNhapLieuRows(dateObj, [{
        maNV: code,
        hoTen: empName,
        duAn: String(payload.duAn || "Chung").trim() || "Chung",
        costCenter: String(payload.costCenter || "Chung").trim() || "Chung",
        tuGio: defStStart,
        denGio: defStEnd,
        soGioTC: tcHours,
        noiDung: String(payload.ghiChu || "Tăng ca Khối Văn phòng").trim() || "Tăng ca Khối Văn phòng"
      }]);
    } else {
      clearOtNhapLieuRow(code, isoStaff);
    }

    SpreadsheetApp.flush();
    invalidateDataCache();
    return { message: "Đã cập nhật Tăng ca / Nghỉ phép ngày " + toDisplayDate(dateObj) + " cho nhân viên " + code + " (đồng bộ TANG CA + NHAP LIỆU)." };
  } finally {
    lock.releaseLock();
  }
}

function adminDeleteStaffRow(targetMaNV, dateStr) {
  var code = cleanCode(targetMaNV);
  var dateObj = parseDateValue(dateStr);
  if (!code || !dateObj) throw new Error("Thiếu Mã NV hoặc Ngày cần xóa.");
  var iso = toIsoDate(dateObj);

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var ss = openStaffSS();
    var shTC = getSheetSafe(ss, CONFIG.GIDS.STAFF_TANG_CA, CONFIG.SHEETS.STAFF_TANG_CA);
    var shNP = getSheetSafe(ss, CONFIG.GIDS.STAFF_NGHI_PHEP, CONFIG.SHEETS.STAFF_NGHI_PHEP);

    if (shTC) {
      var maxTC = Math.min(Math.max(shTC.getLastRow(), 12), 250);
      var tcColB = shTC.getRange(12, 2, maxTC - 11, 1).getValues();
      for (var i = 0; i < tcColB.length; i++) {
        if (cleanCode(tcColB[i][0]) === code) {
          shTC.getRange(i + 12, findStaffDateCol(shTC, dateObj)).clearContent();
          break;
        }
      }
    }
    if (shNP) {
      var maxNP = Math.min(Math.max(shNP.getLastRow(), 12), 250);
      var npColB = shNP.getRange(12, 2, maxNP - 11, 1).getValues();
      for (var j = 0; j < npColB.length; j++) {
        if (cleanCode(npColB[j][0]) === code) {
          shNP.getRange(j + 12, findStaffDateCol(shNP, dateObj)).clearContent();
          break;
        }
      }
    }

    clearOtNhapLieuRow(code, iso);

    SpreadsheetApp.flush();
    invalidateDataCache();
    return { message: "Đã xóa dữ liệu Tăng ca & Nghỉ phép ngày " + toDisplayDate(dateObj) + " của nhân viên " + code + " (đồng bộ TANG CA + NGHI PHEP-KL + NHAP LIỆU)." };
  } finally {
    lock.releaseLock();
  }
}
