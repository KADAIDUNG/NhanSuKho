(function () {
  "use strict";

  var session = AppAuth.requirePcSession();
  if (!session) return;

  var TAB_TITLES = {
    dashboard: "Bảng tổng quan",
    hr: "Hồ sơ công nhân",
    report: "Tổng hợp công & tăng ca",
    matrix: "Lịch công & tăng ca trực quan",
    forms: "Danh sách biểu mẫu in ấn",
    settings: "Tùy chỉnh không gian làm việc"
  };

  var state = {
    scope: "worker",
    activeTab: "dashboard",
    pageSize: 20,
    autoRefreshTimer: null,
    workers: [],
    filteredHR: [],
    hrPage: 1,
    hrSort: { col: "maNV", dir: 1 },
    logs: [],
    filteredLogs: [],
    logPage: 1,
    logSort: { col: "ngayIso", dir: -1 },
    monthData: null,
    currentMonth: AppUtils.currentMonthKey(),
    selectedBulkCC: {},
    selectedBulkOT: {},
    formOT15: [],
    formXnc: [],
    formGt: [],
    formCn: []
  };

  var toastTimer = null;

  function toast(msg) {
    var el = document.getElementById("toast");
    if (!el) return;
    el.textContent = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.textContent = ""; }, 3500);
  }

  function showErrorNotice(msg) {
    var el = document.getElementById("error-notice");
    if (!el) return;
    if (!msg) {
      el.hidden = true;
      el.textContent = "";
    } else {
      el.hidden = false;
      el.textContent = msg;
    }
  }

  function initUI() {
    var cfg = AppAuth.getConfig();
    if (cfg.SHEETS) {
      var wLink = document.getElementById("link-worker-sheet");
      var sLink = document.getElementById("link-staff-sheet");
      var otLink = document.getElementById("link-ot-sheet");
      var uLink = document.getElementById("link-user-sheet");
      if (wLink && cfg.SHEETS.WORKER_URL) wLink.href = cfg.SHEETS.WORKER_URL;
      if (sLink && cfg.SHEETS.STAFF_URL) sLink.href = cfg.SHEETS.STAFF_URL;
      if (otLink && cfg.SHEETS.OT_LOG_URL) otLink.href = cfg.SHEETS.OT_LOG_URL;
      if (uLink && cfg.SHEETS.USER_URL) uLink.href = cfg.SHEETS.USER_URL;
    }

    document.getElementById("admin-name").textContent = session.hoTen || (session.role === "admin" ? "Quản trị viên" : "Quản lý");
    document.getElementById("admin-id").textContent = "MSNV: " + session.maNV + " • " + (session.roleLabel || "");
    document.getElementById("admin-avatar").textContent = AppUtils.initials(session.hoTen || "QL");
    if (session.role === "admin") {
      var admLink = document.getElementById("link-admin-console");
      if (admLink) admLink.style.display = "flex";
    }

    if (AppAuth.isDemoMode()) {
      document.getElementById("demo-notice").hidden = false;
    }

    var now = new Date();
    document.getElementById("date-chip").textContent =
      AppUtils.getWeekdayVi(AppUtils.todayIso()) + ", " + AppUtils.formatDisplayDate(AppUtils.todayIso());

    var today = AppUtils.todayIso();
    var month = AppUtils.currentMonthKey();
    document.getElementById("report-month").value = month;
    document.getElementById("matrix-month").value = month;
    document.getElementById("pc-ot-date").value = today;
    document.getElementById("pc-gt-month").value = month;
    document.getElementById("pc-cn-month").value = month;
    document.getElementById("ot-date").value = today;
    document.getElementById("bulk-cc-date").value = today;

    var dStr = AppUtils.pad2(now.getDate());
    var mStr = AppUtils.pad2(now.getMonth() + 1);
    var yStr = String(now.getFullYear());
    document.getElementById("pc-xnc-sign-date").value = "Ngày " + dStr + " tháng " + mStr + " năm " + yStr;
    document.getElementById("pc-gt-header-date").value = "Rạch Dừa, ngày " + dStr + " tháng " + mStr + " năm " + yStr;

    if (localStorage.getItem("dd_pc_theme") === "dark") {
      document.body.classList.add("dark");
    }

    state.formXnc = [{ ngay: today, gioVao: "07:30", gioRa: "16:30", lyDo: "Quên quẹt vân tay", bangChung: "Xác nhận Tổ trưởng" }];
    renderPCXncTable();

    // Event delegation for dynamic action buttons and pickers (prevents XSS & scroll reset)
    var hrBody = document.getElementById("hr-body");
    if (hrBody) {
      hrBody.addEventListener("click", function (ev) {
        var btn = ev.target.closest("button[data-emp-code]");
        if (btn) window.openEmployeeDetail(btn.getAttribute("data-emp-code"));
      });
    }
    var ovBody = document.getElementById("overview-table-body");
    if (ovBody) {
      ovBody.addEventListener("click", function (ev) {
        var btn = ev.target.closest("button[data-ov-code]");
        if (btn) window.openOverviewDetail(btn.getAttribute("data-ov-code"));
      });
    }
    ["bulk-emp-list", "ot-emp-list"].forEach(function (listId) {
      var listEl = document.getElementById(listId);
      if (listEl) {
        listEl.addEventListener("change", function (ev) {
          var cb = ev.target.closest("input[type='checkbox'][data-pick-code]");
          if (!cb) return;
          window.onTogglePicker(cb.getAttribute("data-pick-prefix"), cb.getAttribute("data-pick-code"), cb.checked);
        });
      }
    });
  }

  // --------------------------------------------------------------------------
  // ĐIỀU HƯỚNG & GIAO DIỆN
  // --------------------------------------------------------------------------
  window.toggleMenu = function (force) {
    document.body.classList.toggle("menuopen", force === undefined ? !document.body.classList.contains("menuopen") : Boolean(force));
  };

  window.toggleTheme = function () {
    document.body.classList.toggle("dark");
    localStorage.setItem("dd_pc_theme", document.body.classList.contains("dark") ? "dark" : "light");
  };

  window.switchTab = function (tab) {
    state.activeTab = tab;
    document.querySelectorAll(".view").forEach(function (v) { v.classList.remove("active"); });
    var target = document.getElementById("view-" + tab);
    if (target) target.classList.add("active");

    document.querySelectorAll(".nav button[data-tab]").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-tab") === tab);
    });
    document.getElementById("page-title").textContent = TAB_TITLES[tab] || "Quản trị";
    window.toggleMenu(false);

    if ((tab === "report" || tab === "matrix") && !state.monthData) {
      window.loadMonthlyData(state.currentMonth);
    }
  };

  window.setSize = function (val) {
    state.pageSize = parseInt(val, 10) || 20;
    state.logPage = 1;
    state.hrPage = 1;
    renderLogsTable();
    renderHRTable();
  };

  window.setRefresh = function (sec) {
    clearInterval(state.autoRefreshTimer);
    var s = parseInt(sec, 10) || 0;
    if (s > 0) {
      state.autoRefreshTimer = setInterval(function () {
        if (state.activeTab === "dashboard") window.loadDashboardData(false);
      }, s * 1000);
    }
  };

  window.refreshAll = function () {
    AppApi.invalidateCache();
    AppApi.call("clearServerCache")
      .catch(function () {})
      .finally(function () {
        window.loadDashboardData(true, true);
      });
  };

  function applyDashboardPayload(data, meta) {
    if (!data) return;
    state.workers = Array.isArray(data.workers) ? data.workers : [];
    state.logs = Array.isArray(data.logs) ? data.logs : [];

    if (data.defaultMonth && !state.monthData) {
      state.currentMonth = data.defaultMonth;
      document.getElementById("report-month").value = data.defaultMonth;
      document.getElementById("matrix-month").value = data.defaultMonth;
      document.getElementById("pc-gt-month").value = data.defaultMonth;
      document.getElementById("pc-cn-month").value = data.defaultMonth;
    }

    var st = data.stats || {};
    var useLatest = (st.todayCC === 0 && st.todayTC === 0 && st.latestDateDisplay);
    document.getElementById("stat-cc-label").textContent = useLatest ? ("Chấm công (" + st.latestDateDisplay + ")") : "Lượt chấm công hôm nay";
    document.getElementById("stat-tc-label").textContent = useLatest ? ("Tăng ca (" + st.latestDateDisplay + ")") : "Lượt đăng ký tăng ca";
    document.getElementById("stat-cc").textContent = useLatest ? st.latestCC : (st.todayCC || 0);
    document.getElementById("stat-tc").textContent = useLatest ? st.latestTC : (st.todayTC || 0);
    document.getElementById("stat-cc-sub").textContent = useLatest ? "Ngày có ghi nhận gần nhất" : "Ghi nhận hôm nay từ NHAP CONG";
    document.getElementById("stat-tc-sub").textContent = useLatest ? "Ngày có ghi nhận gần nhất" : "Ghi nhận hôm nay";
    document.getElementById("stat-hr").textContent = st.totalWorkers || state.workers.length;
    document.getElementById("stat-active").textContent = st.activeWorkers || state.workers.length;

    populateDeptFilters();
    populateEmployeeDatalist();
    window.filterLogs();
    window.filterHR();
    window.renderCharts();

    var nowStr = new Date().toLocaleTimeString("vi-VN");
    var suffix = (meta && meta.fromCache) ? " (từ bộ nhớ đệm — đang cập nhật ngầm…)" : (" lúc " + nowStr);
    var unitLabel = state.scope === "staff" ? "nhân viên" : "công nhân";
    document.getElementById("last-sync").textContent = "Đồng bộ" + suffix;
    document.getElementById("sync-detail").textContent = "Đã tải " + state.workers.length + " " + unitLabel + " & " + state.logs.length + " lượt" + suffix;
  }

  function applyMatrixPayload(data) {
    if (!data) return;
    state.monthData = data;
    state.currentMonth = data.month || state.currentMonth;
    document.getElementById("report-month").value = state.currentMonth;
    document.getElementById("matrix-month").value = state.currentMonth;

    var s = data.summary || {};
    document.getElementById("rep-tong-ngaycong").textContent = AppUtils.formatHours(s.tongNgayCong || 0);
    document.getElementById("rep-tong-giotc").textContent = AppUtils.formatHours(s.tongGioTC || 0) + "h";
    document.getElementById("rep-so-nv-cocong").textContent = s.soNvCoCong || 0;
    document.getElementById("rep-so-nv-40h").textContent = s.soNvTren40h || 0;

    window.filterOverview();
    window.filterMatrix();
  }

  // --------------------------------------------------------------------------
  // TẢI DỮ LIỆU TỔNG QUAN + NHÂN SỰ + MA TRẬN TRONG 1 REQUEST DUY NHẤT (SWR)
  // --------------------------------------------------------------------------
  window.switchScope = function (newScope) {
    state.scope = (newScope === "staff") ? "staff" : "worker";
    state.monthData = null;
    state.formOT15 = [];
    state.formGt = [];
    state.formCn = [];
    ["hr-department", "overview-dept", "matrix-dept"].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.value = "";
    });
    var isStaff = state.scope === "staff";
    var wBtn = document.getElementById("scope-btn-worker");
    var sBtn = document.getElementById("scope-btn-staff");
    if (wBtn) wBtn.classList.toggle("active", !isStaff);
    if (sBtn) sBtn.classList.toggle("active", isStaff);
    document.getElementById("pc-breadcrumb").textContent = isStaff ? "Workspace / Khối Nhân viên Văn phòng" : "Workspace / Khối Công nhân";
    document.getElementById("welcome-title").textContent = isStaff
      ? "Quản lý tăng ca & nghỉ phép Khối Nhân viên."
      : "Quản lý công & tăng ca Khối Công nhân.";
    document.getElementById("welcome-text").textContent = isStaff
      ? "Đồng bộ trực tiếp Sheet Nhân viên (TANG CA & NGHI PHEP-KL), xem ma trận 1–31 ngày và xuất 4 mẫu biểu chuẩn."
      : "Theo dõi 4 ca làm việc (CA1/CA2A/CA2B/CA3), nghỉ phép, vân tay và xuất 4 biểu mẫu chuẩn trên một giao diện.";
    document.getElementById("btn-top-cc").textContent = isStaff ? "✓ Báo nghỉ hàng loạt" : "✓ Chấm công hàng loạt";
    window.loadDashboardData(false, false);
  };

  window.loadDashboardData = function (showToastMsg, forceRefresh) {
    var btn = document.getElementById("refresh-dashboard");
    if (btn) btn.disabled = true;
    showErrorNotice("");

    var monthParam = state.monthData ? state.currentMonth : "";
    AppApi.fetchSWR(
      "pc_boot_" + state.scope + "_" + (monthParam || "auto"),
      "getPcBootstrap",
      [monthParam, state.scope],
      function (boot, meta) {
        if (boot && boot.dashboard) applyDashboardPayload(boot.dashboard, meta);
        if (boot && boot.matrix) applyMatrixPayload(boot.matrix);
      },
      { force: Boolean(forceRefresh || showToastMsg) }
    )
      .then(function () {
        if (showToastMsg) toast("Đã đồng bộ dữ liệu mới nhất!");
      })
      .catch(function (err) {
        if (err && /Hành động không hợp lệ:\s*getPcBootstrap/i.test(err.message || "")) {
          return AppApi.call("getDashboardData", monthParam, state.scope)
            .then(function (dash) {
              applyDashboardPayload(dash, { fromCache: false });
              showErrorNotice("Apps Script đang chạy bản cũ. Hãy dán lại apps-script/Mã.gs mới nhất và chọn Triển khai -> Quản lý bản triển khai -> Phiên bản mới.");
            })
            .catch(function (e2) {
              showErrorNotice("Lỗi tải dữ liệu: " + e2.message);
            });
        }
        showErrorNotice("Lỗi tải dữ liệu: " + err.message);
      })
      .finally(function () {
        if (btn) btn.disabled = false;
      });
  };

  function populateDeptFilters() {
    var depts = {};
    state.workers.forEach(function (w) {
      var d = w.xuongPhong || w.toNhom || "PHÒNG KHO";
      depts[d] = true;
    });
    var keys = Object.keys(depts).sort();
    ["hr-department", "overview-dept", "matrix-dept"].forEach(function (id) {
      var sel = document.getElementById(id);
      if (!sel) return;
      var prev = sel.value;
      sel.innerHTML = '<option value="">Tất cả Xưởng / Phòng</option>' +
        keys.map(function (k) { return '<option value="' + AppUtils.escHtml(k) + '">' + AppUtils.escHtml(k) + "</option>"; }).join("");
      sel.value = prev;
    });
  }

  function populateEmployeeDatalist() {
    var dl = document.getElementById("employeeOptions");
    if (!dl) return;
    dl.innerHTML = state.workers.map(function (w) {
      return '<option value="' + AppUtils.escHtml(w.maNV + " - " + w.hoTen) + '"></option>';
    }).join("");
  }

  // --------------------------------------------------------------------------
  // BIỂU ĐỒ TỔNG QUAN
  // --------------------------------------------------------------------------
  window.renderCharts = function () {
    var chartType = document.getElementById("chart-type").value;
    var countsByDay = {};
    state.logs.forEach(function (l) {
      if (chartType !== "all" && l.loai !== chartType) return;
      countsByDay[l.ngayIso] = (countsByDay[l.ngayIso] || 0) + 1;
    });

    var days = Object.keys(countsByDay).sort().slice(-7);
    var actBox = document.getElementById("activity-chart");
    if (!days.length) {
      actBox.innerHTML = '<div class="empty" style="width:100%;">Chưa có dữ liệu biểu đồ.</div>';
    } else {
      var maxVal = Math.max.apply(null, days.map(function (d) { return countsByDay[d]; })) || 1;
      actBox.innerHTML = days.map(function (d) {
        var v = countsByDay[d];
        var pct = Math.max(8, Math.round((v / maxVal) * 100));
        var shortLabel = d.slice(8, 10) + "/" + d.slice(5, 7);
        return (
          '<div class="barcol">' +
            '<div class="barvalue">' + v + "</div>" +
            '<div class="bar" style="--height:' + pct + '%" title="' + AppUtils.formatDisplayDate(d) + ": " + v + ' lượt"></div>' +
            '<div class="barlabel">' + shortLabel + "</div>" +
          "</div>"
        );
      }).join("");
    }

    var groupCount = {};
    state.workers.forEach(function (w) {
      var g = w.toNhom || w.xuongPhong || "KHO";
      groupCount[g] = (groupCount[g] || 0) + 1;
    });
    var groups = Object.keys(groupCount).sort(function (a, b) { return groupCount[b] - groupCount[a]; });
    var totalW = state.workers.length || 1;
    document.getElementById("department-chart").innerHTML = groups.length
      ? groups.map(function (g) {
          var c = groupCount[g];
          var pct = Math.round((c / totalW) * 100);
          return (
            '<div class="dept">' +
              '<div class="deptlabel"><b>' + AppUtils.escHtml(g) + "</b><span>" + c + " người (" + pct + "%)</span></div>" +
              '<div class="track"><div style="width:' + pct + '%"></div></div>' +
            "</div>"
          );
        }).join("")
      : '<div class="empty">Chưa có dữ liệu tổ nhóm.</div>';
  };

  // --------------------------------------------------------------------------
  // BẢNG LỊCH SỬ (TAB 1) & NHÂN SỰ (TAB 2)
  // --------------------------------------------------------------------------
  window.filterLogs = function () {
    var q = (document.getElementById("search-log").value || "").toLowerCase().trim();
    var type = document.getElementById("log-type").value;
    var from = document.getElementById("log-from").value;
    var to = document.getElementById("log-to").value;

    state.filteredLogs = state.logs.filter(function (l) {
      if (type && l.loai !== type) return false;
      if (from && l.ngayIso < from) return false;
      if (to && l.ngayIso > to) return false;
      if (q) {
        var hay = (l.maNV + " " + l.hoTen + " " + l.chiTiet + " " + l.ghiChu).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
    state.logPage = 1;
    sortArray(state.filteredLogs, state.logSort);
    renderLogsTable();
  };

  function renderLogsTable() {
    var tbody = document.getElementById("table-body");
    var total = state.filteredLogs.length;
    if (!total) {
      tbody.innerHTML = '<tr><td colspan="6" class="empty">Không tìm thấy lượt ghi nhận phù hợp.</td></tr>';
      document.getElementById("log-pager").innerHTML = "";
      return;
    }

    var start = (state.logPage - 1) * state.pageSize;
    var slice = state.filteredLogs.slice(start, start + state.pageSize);
    tbody.innerHTML = slice.map(function (l) {
      var badgeCls = l.loai === "Tăng Ca" ? "badge ot" : (l.loai === "Nghỉ phép" ? "badge off" : "badge");
      return (
        "<tr>" +
          "<td><b>" + AppUtils.escHtml(l.ngay) + "</b></td>" +
          "<td>" + AppUtils.escHtml(l.maNV) + "</td>" +
          '<td><div class="person"><span class="miniavatar">' + AppUtils.initials(l.hoTen) + "</span><b>" + AppUtils.escHtml(l.hoTen) + "</b></div></td>" +
          '<td><span class="' + badgeCls + '">' + AppUtils.escHtml(l.loai) + "</span></td>" +
          "<td>" + AppUtils.escHtml(l.chiTiet) + "</td>" +
          '<td class="wrap">' + AppUtils.escHtml(l.ghiChu) + "</td>" +
        "</tr>"
      );
    }).join("");

    renderPager("log-pager", total, state.logPage, function (p) { state.logPage = p; renderLogsTable(); });
  }

  window.filterHR = function () {
    var q = (document.getElementById("search-hr").value || "").toLowerCase().trim();
    var dept = document.getElementById("hr-department").value;
    var st = document.getElementById("hr-status").value;

    state.filteredHR = state.workers.filter(function (w) {
      var wDept = w.xuongPhong || w.toNhom || "PHÒNG KHO";
      if (dept && wDept !== dept) return false;
      var isOff = String(w.trangThai || "").toLowerCase().indexOf("nghỉ") !== -1;
      if (st === "active" && isOff) return false;
      if (st === "off" && !isOff) return false;
      if (q) {
        var hay = (w.maNV + " " + w.hoTen + " " + w.xuongPhong + " " + w.toNhom + " " + w.viTri).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
    state.hrPage = 1;
    sortArray(state.filteredHR, state.hrSort);
    renderHRTable();
  };

  function renderHRTable() {
    var tbody = document.getElementById("hr-body");
    var total = state.filteredHR.length;
    if (!total) {
      tbody.innerHTML = '<tr><td colspan="7" class="empty">Không có hồ sơ công nhân phù hợp.</td></tr>';
      document.getElementById("hr-pager").innerHTML = "";
      return;
    }

    var start = (state.hrPage - 1) * state.pageSize;
    var slice = state.filteredHR.slice(start, start + state.pageSize);
    tbody.innerHTML = slice.map(function (w) {
      var isOff = String(w.trangThai || "").toLowerCase().indexOf("nghỉ") !== -1;
      return (
        "<tr>" +
          "<td><b>" + AppUtils.escHtml(w.maNV) + "</b></td>" +
          '<td><div class="person"><span class="miniavatar">' + AppUtils.initials(w.hoTen) + "</span><div><b>" + AppUtils.escHtml(w.hoTen) + '</b><div class="sub">' + AppUtils.escHtml(w.roleLabel || "Công nhân") + "</div></div></div></td>" +
          "<td>" + AppUtils.escHtml(w.xuongPhong) + "</td>" +
          "<td>" + AppUtils.escHtml(w.toNhom) + "</td>" +
          "<td>" + AppUtils.escHtml(w.viTri) + "</td>" +
          '<td><span class="badge ' + (isOff ? "off" : "") + '">' + AppUtils.escHtml(w.trangThai || "Đang làm việc") + "</span></td>" +
          '<td><button class="btn" style="min-height:32px;padding:4px 10px;" data-emp-code="' + AppUtils.escHtml(w.maNV) + '">Chi tiết</button></td>' +
        "</tr>"
      );
    }).join("");

    renderPager("hr-pager", total, state.hrPage, function (p) { state.hrPage = p; renderHRTable(); });
  }

  window.openEmployeeDetail = function (maNV) {
    var w = state.workers.find(function (x) { return x.maNV === maNV; });
    if (!w) return;
    document.getElementById("employee-detail").innerHTML =
      '<dl class="detail">' +
        "<dt>Mã NV</dt><dd><b>" + AppUtils.escHtml(w.maNV) + "</b></dd>" +
        "<dt>Họ &amp; tên</dt><dd><b>" + AppUtils.escHtml(w.hoTen) + "</b></dd>" +
        "<dt>Quyền hệ thống</dt><dd>" + AppUtils.escHtml(w.roleLabel || "Công nhân") + "</dd>" +
        "<dt>Xưởng / Phòng</dt><dd>" + AppUtils.escHtml(w.xuongPhong) + "</dd>" +
        "<dt>Tổ / Nhóm</dt><dd>" + AppUtils.escHtml(w.toNhom) + "</dd>" +
        "<dt>Vị trí</dt><dd>" + AppUtils.escHtml(w.viTri) + "</dd>" +
        "<dt>Ngày vào làm</dt><dd>" + AppUtils.escHtml(w.ngayVao || "—") + "</dd>" +
        "<dt>Ngày chính thức</dt><dd>" + AppUtils.escHtml(w.ngayChinhThuc || "—") + "</dd>" +
        "<dt>Trạng thái</dt><dd>" + AppUtils.escHtml(w.trangThai || "Đang làm việc") + "</dd>" +
      "</dl>";

    document.getElementById("detail-report").onclick = function () {
      document.getElementById("employee-dialog").close();
      window.switchTab("forms");
      window.openPCFormType("canhan");
      document.getElementById("pc-cn-emp").value = w.maNV + " - " + w.hoTen;
      window.onPickCnEmployee(document.getElementById("pc-cn-emp").value);
      window.loadPCCaNhanData();
    };
    document.getElementById("employee-dialog").showModal();
  };

  function renderPager(elId, total, page, onPage) {
    var totalPages = Math.max(1, Math.ceil(total / state.pageSize));
    var el = document.getElementById(elId);
    el.innerHTML =
      "<span>Hiển thị " + Math.min(total, (page - 1) * state.pageSize + 1) + "–" + Math.min(total, page * state.pageSize) + " / " + total + " dòng</span>" +
      '<div class="actions">' +
        '<button class="btn" ' + (page <= 1 ? "disabled" : "") + ' data-p="' + (page - 1) + '">← Trước</button>' +
        "<span>Trang " + page + " / " + totalPages + "</span>" +
        '<button class="btn" ' + (page >= totalPages ? "disabled" : "") + ' data-p="' + (page + 1) + '">Sau →</button>' +
      "</div>";
    el.querySelectorAll("button[data-p]").forEach(function (b) {
      b.onclick = function () { onPage(parseInt(b.getAttribute("data-p"), 10)); };
    });
  }

  function sortArray(arr, sortCfg) {
    arr.sort(function (a, b) {
      var av = String(a[sortCfg.col] || "");
      var bv = String(b[sortCfg.col] || "");
      return av.localeCompare(bv, "vi") * sortCfg.dir;
    });
  }

  window.sortTable = function (table, col) {
    var cfg = table === "dashboard" ? state.logSort : state.hrSort;
    if (cfg.col === col) cfg.dir *= -1;
    else { cfg.col = col; cfg.dir = 1; }
    if (table === "dashboard") { state.logPage = 1; sortArray(state.filteredLogs, cfg); renderLogsTable(); }
    else { state.hrPage = 1; sortArray(state.filteredHR, cfg); renderHRTable(); }
  };

  window.resetFilters = function (section) {
    if (section === "dashboard") {
      document.getElementById("search-log").value = "";
      document.getElementById("log-type").value = "";
      document.getElementById("log-from").value = "";
      document.getElementById("log-to").value = "";
      window.filterLogs();
    } else {
      document.getElementById("search-hr").value = "";
      document.getElementById("hr-department").value = "";
      document.getElementById("hr-status").value = "";
      window.filterHR();
    }
  };

  // --------------------------------------------------------------------------
  // TAB 3 (TỔNG HỢP) & TAB 4 (MA TRẬN CÔNG 1..31 NGÀY)
  // --------------------------------------------------------------------------
  window.shiftReportMonth = function (delta) {
    var parts = (state.currentMonth || AppUtils.currentMonthKey()).split("-");
    var d = new Date(Number(parts[0]), Number(parts[1]) - 1 + delta, 1);
    var nextKey = d.getFullYear() + "-" + AppUtils.pad2(d.getMonth() + 1);
    window.loadMonthlyData(nextKey);
  };

  window.loadMonthlyData = function (monthStr) {
    var m = monthStr || state.currentMonth || AppUtils.currentMonthKey();
    state.currentMonth = m;
    document.getElementById("report-month").value = m;
    document.getElementById("matrix-month").value = m;

    if (!state.monthData || state.monthData.month !== m) {
      document.getElementById("overview-table-body").innerHTML = '<tr><td colspan="10" class="empty">Đang tải dữ liệu tháng ' + AppUtils.escHtml(m) + "…</td></tr>";
      document.getElementById("matrix-tbody").innerHTML = '<tr><td class="empty">Đang dựng ma trận lịch tháng ' + AppUtils.escHtml(m) + "…</td></tr>";
    }

    AppApi.fetchSWR(
      "pc_matrix_" + state.scope + "_" + m,
      "getMonthlyMatrix",
      [m, state.scope],
      function (data) { applyMatrixPayload(data); }
    ).catch(function (err) {
      showErrorNotice("Lỗi tải tổng hợp tháng: " + err.message);
    });
  };

  function filterMonthEmployees(searchId, deptId, otFilterId) {
    if (!state.monthData || !state.monthData.employees) return [];
    var q = (document.getElementById(searchId).value || "").toLowerCase().trim();
    var dept = document.getElementById(deptId).value;
    var otf = document.getElementById(otFilterId).value;

    return state.monthData.employees.filter(function (e) {
      var eDept = e.xuongPhong || e.toNhom || "PHÒNG KHO";
      if (dept && eDept !== dept) return false;
      if (otf === "has-ot" && e.tongGioTC <= 0) return false;
      if (otf === "ge-40" && e.tongGioTC < 40) return false;
      if (otf === "no-ot" && e.tongGioTC > 0) return false;
      if (q) {
        var hay = (e.maNV + " " + e.hoTen + " " + e.viTri + " " + e.toNhom).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  window.filterOverview = function () {
    var list = filterMonthEmployees("overview-search", "overview-dept", "overview-ot-filter");
    var tbody = document.getElementById("overview-table-body");
    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="10" class="empty">Không có dữ liệu công nhân phù hợp trong tháng này.</td></tr>';
      return;
    }

    tbody.innerHTML = list.map(function (e, idx) {
      var otCls = e.tongGioTC >= 40 ? "pill-metric-ot danger" : (e.tongGioTC > 0 ? "pill-metric-ot active" : "pill-metric-ot zero");
      return (
        "<tr>" +
          "<td>" + (idx + 1) + "</td>" +
          "<td><b>" + AppUtils.escHtml(e.maNV) + "</b></td>" +
          "<td><b>" + AppUtils.escHtml(e.hoTen) + "</b></td>" +
          "<td>" + AppUtils.escHtml(e.toNhom || e.xuongPhong) + '<div class="sub">' + AppUtils.escHtml(e.viTri) + "</div></td>" +
          '<td style="text-align:center"><span class="pill-metric-work">' + AppUtils.formatHours(e.tongNgayCong) + " ngày</span></td>" +
          '<td style="text-align:center">' + AppUtils.formatHours(e.tongTCThuong) + "h</td>" +
          '<td style="text-align:center">' + AppUtils.formatHours(e.tongTCCN) + "h</td>" +
          '<td style="text-align:center"><span class="' + otCls + '">' + AppUtils.formatHours(e.tongGioTC) + "h</span></td>" +
          '<td style="text-align:center">' + (e.congCom || 0) + "</td>" +
          '<td style="text-align:center"><button class="btn" style="min-height:30px;padding:3px 10px;" data-ov-code="' + AppUtils.escHtml(e.maNV) + '">Chi tiết</button></td>' +
        "</tr>"
      );
    }).join("");
  };

  window.openOverviewDetail = function (maNV) {
    if (!state.monthData) return;
    var emp = state.monthData.employees.find(function (x) { return x.maNV === maNV; });
    if (!emp) return;
    document.getElementById("ov-dialog-title").textContent = emp.maNV + " — " + emp.hoTen;
    document.getElementById("ov-dialog-sub").textContent =
      "Tháng " + state.monthData.month + " • Ngày công: " + AppUtils.formatHours(emp.tongNgayCong) + " • Tổng TC: " + AppUtils.formatHours(emp.tongGioTC) + "h";

    var tbody = document.getElementById("ov-dialog-tbody");
    if (!emp.otDetails || !emp.otDetails.length) {
      tbody.innerHTML = '<tr><td colspan="4" class="empty">Không có ngày tăng ca trong tháng này.</td></tr>';
    } else {
      tbody.innerHTML = emp.otDetails.map(function (d) {
        var timeInfo = d.ca + ((d.tuGio && d.denGio) ? (" (" + d.tuGio + "–" + d.denGio + ")") : "");
        return (
          "<tr>" +
            "<td><b>" + AppUtils.escHtml(d.ngay) + '</b><div class="sub">' + AppUtils.escHtml(d.thu) + "</div></td>" +
            "<td>" + AppUtils.escHtml(timeInfo) + "</td>" +
            '<td><span class="badge ot">+' + AppUtils.formatHours(d.soGio) + "h</span></td>" +
            '<td class="wrap">' + AppUtils.escHtml(d.noiDung) + "</td>" +
          "</tr>"
        );
      }).join("");
    }
    document.getElementById("overview-emp-dialog").showModal();
  };

  window.filterMatrix = function () {
    if (!state.monthData) return;
    var list = filterMonthEmployees("matrix-search", "matrix-dept", "matrix-ot-filter");
    var daysInMonth = state.monthData.daysInMonth || 30;
    var y = state.monthData.year;
    var mo = state.monthData.monthNum;
    var today = AppUtils.todayIso();
    var shortDayNames = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

    var headCells = '<th class="col-sticky-stt">STT</th><th class="col-sticky-emp">Công nhân</th>';
    for (var d = 1; d <= daysInMonth; d++) {
      var iso = y + "-" + AppUtils.pad2(mo) + "-" + AppUtils.pad2(d);
      var wd = new Date(y, mo - 1, d).getDay();
      var isSun = wd === 0;
      var isToday = iso === today;
      var thCls = "col-day" + (isSun ? " col-sunday" : "") + (isToday ? " col-today" : "");
      var wrapCls = "day-head-wrap" + (isSun ? " sunday" : "") + (isToday ? " today" : "");
      headCells += '<th class="' + thCls + '"><div class="' + wrapCls + '"><span class="day-num">' + d + '</span><span class="day-name">' + (isToday ? "NAY" : shortDayNames[wd]) + "</span></div></th>";
    }
    headCells += '<th class="col-summary-work">Ngày công</th><th class="col-summary-ot">Tổng TC</th>';
    document.getElementById("matrix-thead").innerHTML = "<tr>" + headCells + "</tr>";

    var tbody = document.getElementById("matrix-tbody");
    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="' + (daysInMonth + 4) + '" class="empty">Không có dữ liệu công nhân phù hợp.</td></tr>';
      return;
    }

    tbody.innerHTML = list.map(function (emp, idx) {
      var rowHtml =
        '<td class="col-sticky-stt">' + (idx + 1) + "</td>" +
        '<td class="col-sticky-emp"><div class="matrix-person">' +
          '<div class="matrix-avatar">' + AppUtils.initials(emp.hoTen) + "</div>" +
          '<div class="matrix-emp-info">' +
            '<div class="matrix-emp-name">' + AppUtils.escHtml(emp.hoTen) + "</div>" +
            '<div class="matrix-emp-meta"><span class="emp-code">' + AppUtils.escHtml(emp.maNV) + '</span><span>•</span><span class="emp-role">' + AppUtils.escHtml(emp.viTri) + "</span></div>" +
          "</div>" +
        "</div></td>";

      for (var day = 1; day <= daysInMonth; day++) {
        var iso2 = y + "-" + AppUtils.pad2(mo) + "-" + AppUtils.pad2(day);
        var isSun2 = new Date(y, mo - 1, day).getDay() === 0;
        var isToday2 = iso2 === today;
        var tdCls = "col-day" + (isSun2 ? " col-sunday" : "") + (isToday2 ? " col-today" : "");
        var cell = emp.days && emp.days[String(day)];

        if (!cell || (cell.hc <= 0 && cell.tc <= 0 && !cell.leave)) {
          rowHtml += '<td class="' + tdCls + '"><span class="cell-empty">–</span></td>';
        } else {
          var tipParts = [];
          if (cell.ca) tipParts.push("Ca: " + cell.ca);
          if (cell.tuGio && cell.denGio) tipParts.push("TC: " + cell.tuGio + "–" + cell.denGio);
          if (cell.reason) tipParts.push("ND: " + cell.reason);
          if (cell.handkey) tipParts.push("Vân tay: " + cell.handkey);
          var titleAttr = tipParts.length ? (' title="' + AppUtils.escHtml(tipParts.join(" | ")) + '"') : "";

          var stack = "";
          if (cell.leave) stack += '<span class="pill-leave"' + titleAttr + ">" + AppUtils.escHtml(cell.leave) + "</span>";
          if (cell.hc > 0) stack += '<span class="pill-hc"' + titleAttr + ">" + AppUtils.formatHours(cell.hc) + "h</span>";
          if (cell.tc > 0) stack += '<span class="pill-tc"' + titleAttr + ">+" + AppUtils.formatHours(cell.tc) + "h</span>";
          rowHtml += '<td class="' + tdCls + '"><div class="cell-badge-stack">' + stack + "</div></td>";
        }
      }

      var otCls = emp.tongGioTC >= 40 ? "pill-metric-ot danger" : (emp.tongGioTC > 0 ? "pill-metric-ot active" : "pill-metric-ot zero");
      rowHtml +=
        '<td class="col-summary-work"><span class="pill-metric-work">' + AppUtils.formatHours(emp.tongNgayCong) + "d</span></td>" +
        '<td class="col-summary-ot"><span class="' + otCls + '">' + AppUtils.formatHours(emp.tongGioTC) + "h</span></td>";

      return "<tr>" + rowHtml + "</tr>";
    }).join("");
  };

  // --------------------------------------------------------------------------
  // CHẤM CÔNG HÀNG LOẠT & ĐĂNG KÝ TĂNG CA HÀNG LOẠT
  // --------------------------------------------------------------------------
  function renderPickerList(listId, countId, selectAllId, searchVal, selectedMap, prefix) {
    var q = String(searchVal || "").toLowerCase().trim();
    var filtered = state.workers.filter(function (w) {
      if (!q) return true;
      return (w.maNV + " " + w.hoTen + " " + w.toNhom + " " + w.xuongPhong).toLowerCase().indexOf(q) !== -1;
    });

    document.getElementById(listId).innerHTML = filtered.map(function (w) {
      var checked = selectedMap[w.maNV] ? "checked" : "";
      return (
        '<label class="emp-pick-row">' +
          '<input type="checkbox" ' + checked + ' data-pick-prefix="' + AppUtils.escHtml(prefix) + '" data-pick-code="' + AppUtils.escHtml(w.maNV) + '">' +
          '<div><b>' + AppUtils.escHtml(w.maNV + " — " + w.hoTen) + '</b><div class="sub" style="margin:0">' + AppUtils.escHtml((w.toNhom || w.xuongPhong) + " • " + w.viTri) + "</div></div>" +
        "</label>"
      );
    }).join("") || '<div class="empty">Không có công nhân phù hợp.</div>';

    updatePickerMeta(countId, selectAllId, searchVal, selectedMap);
  }

  function updatePickerMeta(countId, selectAllId, searchVal, selectedMap) {
    var q = String(searchVal || "").toLowerCase().trim();
    var filtered = state.workers.filter(function (w) {
      if (!q) return true;
      return (w.maNV + " " + w.hoTen + " " + w.toNhom + " " + w.xuongPhong).toLowerCase().indexOf(q) !== -1;
    });
    var count = Object.keys(selectedMap).filter(function (k) { return selectedMap[k]; }).length;
    document.getElementById(countId).textContent = "Đã chọn: " + count;
    document.getElementById(selectAllId).checked = filtered.length > 0 && filtered.every(function (w) { return selectedMap[w.maNV]; });
  }

  window.onTogglePicker = function (prefix, maNV, checked) {
    var map = prefix === "cc" ? state.selectedBulkCC : state.selectedBulkOT;
    map[maNV] = checked;
    if (prefix === "cc") {
      updatePickerMeta("bulk-count", "bulk-select-all", document.getElementById("bulk-search").value, map);
    } else {
      updatePickerMeta("ot-bulk-count", "ot-select-all", document.getElementById("ot-bulk-search").value, map);
    }
  };

  window.openBulkCCModal = function () {
    state.selectedBulkCC = {};
    document.getElementById("bulk-search").value = "";
    window.filterBulkEmp();
    document.getElementById("bulk-cc-dialog").showModal();
  };

  window.filterBulkEmp = function () {
    renderPickerList("bulk-emp-list", "bulk-count", "bulk-select-all", document.getElementById("bulk-search").value, state.selectedBulkCC, "cc");
  };

  window.toggleSelectAllBulk = function (cb) {
    var q = (document.getElementById("bulk-search").value || "").toLowerCase().trim();
    state.workers.forEach(function (w) {
      if (!q || (w.maNV + " " + w.hoTen + " " + w.toNhom + " " + w.xuongPhong).toLowerCase().indexOf(q) !== -1) {
        state.selectedBulkCC[w.maNV] = cb.checked;
      }
    });
    window.filterBulkEmp();
  };

  window.submitBulkCC = function () {
    var maNVs = Object.keys(state.selectedBulkCC).filter(function (k) { return state.selectedBulkCC[k]; });
    var ngay = document.getElementById("bulk-cc-date").value;
    if (!ngay || !maNVs.length) {
      toast("Vui lòng chọn ngày và ít nhất 1 công nhân!");
      return;
    }

    var leaveCode = document.getElementById("bulk-cc-leave").value;
    var effectiveLeave = state.scope === "staff" ? (leaveCode || "PP") : leaveCode;
    var rawHours = parseFloat(document.getElementById("bulk-cc-hours").value);
    var soGioCong = (state.scope === "staff" || (effectiveLeave && effectiveLeave !== "P"))
      ? 0
      : (Number.isFinite(rawHours) ? rawHours : 8);
    if (soGioCong < 0 || soGioCong > 24) {
      toast("Số giờ công phải nằm trong khoảng 0 – 24 giờ!");
      return;
    }

    var btn = document.getElementById("btn-submit-bulk-cc");
    btn.disabled = true;
    btn.textContent = "Đang lưu...";

    AppApi.call("submitAttendance", {
      scope: state.scope,
      maNVs: maNVs,
      ngay: ngay,
      ca: state.scope === "staff" ? "VP" : document.getElementById("bulk-cc-ca").value,
      leaveCode: effectiveLeave,
      soGioCong: soGioCong
    })
      .then(function (res) {
        document.getElementById("bulk-cc-dialog").close();
        toast((res && res.message) || "Đã lưu chấm công hàng loạt!");
        window.refreshAll();
      })
      .catch(function (err) {
        toast("Lỗi: " + err.message);
      })
      .finally(function () {
        btn.disabled = false;
        btn.textContent = "Lưu Chấm Công";
      });
  };

  window.openBulkOTModal = function () {
    state.selectedBulkOT = {};
    document.getElementById("ot-bulk-search").value = "";
    window.filterBulkOTEmp();
    document.getElementById("ot-dialog").showModal();
  };

  window.filterBulkOTEmp = function () {
    renderPickerList("ot-emp-list", "ot-bulk-count", "ot-select-all", document.getElementById("ot-bulk-search").value, state.selectedBulkOT, "ot");
  };

  window.toggleSelectAllOT = function (cb) {
    var q = (document.getElementById("ot-bulk-search").value || "").toLowerCase().trim();
    state.workers.forEach(function (w) {
      if (!q || (w.maNV + " " + w.hoTen + " " + w.toNhom + " " + w.xuongPhong).toLowerCase().indexOf(q) !== -1) {
        state.selectedBulkOT[w.maNV] = cb.checked;
      }
    });
    window.filterBulkOTEmp();
  };

  window.submitAdminOT = function () {
    var maNVs = Object.keys(state.selectedBulkOT).filter(function (k) { return state.selectedBulkOT[k]; });
    var ngay = document.getElementById("ot-date").value;
    var tuGio = document.getElementById("ot-start").value;
    var denGio = document.getElementById("ot-end").value;
    var noiDung = document.getElementById("ot-desc").value.trim();

    if (!ngay || !tuGio || !denGio || !noiDung || !maNVs.length) {
      toast("Vui lòng nhập đủ ngày, giờ, nội dung và chọn công nhân!");
      return;
    }
    if (AppUtils.calcHours(tuGio, denGio, AppUtils.isSundayIso(ngay)) <= 0) {
      toast("Giờ kết thúc phải khác giờ bắt đầu!");
      return;
    }

    var btn = document.getElementById("btn-submit-ot");
    btn.disabled = true;
    btn.textContent = "Đang gửi...";

    AppApi.call("submitOvertime", {
      scope: state.scope,
      maNVs: maNVs,
      ngay: ngay,
      ca: state.scope === "staff" ? "VP" : document.getElementById("ot-ca").value,
      tuGio: tuGio,
      denGio: denGio,
      duAn: document.getElementById("ot-project").value.trim() || "Chung",
      costCenter: document.getElementById("ot-costcenter").value.trim() || "Chung",
      noiDung: noiDung,
      nguoiGui: session.maNV
    })
      .then(function (res) {
        document.getElementById("ot-dialog").close();
        document.getElementById("ot-desc").value = "";
        toast((res && res.message) || "Đã đăng ký tăng ca thành công!");
        window.refreshAll();
      })
      .catch(function (err) {
        toast("Lỗi: " + err.message);
      })
      .finally(function () {
        btn.disabled = false;
        btn.textContent = "Gửi Đăng Ký";
      });
  };

  // --------------------------------------------------------------------------
  // TAB 5: 4 BIỂU MẪU IN ẤN
  // --------------------------------------------------------------------------
  window.openPCFormType = function (type) {
    document.getElementById("pc-forms-selector").classList.remove("active");
    ["ot15", "xnc", "giaitrinh", "canhan"].forEach(function (t) {
      document.getElementById("pc-subview-" + t).classList.toggle("active", t === type);
    });
  };

  window.backToPCFormList = function () {
    document.getElementById("pc-forms-selector").classList.add("active");
    ["ot15", "xnc", "giaitrinh", "canhan"].forEach(function (t) {
      document.getElementById("pc-subview-" + t).classList.remove("active");
    });
  };

  function printCustomTemplate(templateId, orientation) {
    document.body.classList.add("printing-custom-form");
    ["pc-print-ot15", "pc-print-xnc", "pc-print-giaitrinh", "pc-print-canhan"].forEach(function (id) {
      document.getElementById(id).classList.toggle("active-pc-print", id === templateId);
    });
    var el = document.getElementById(templateId);
    var scale = AppUtils.fitPrintToSinglePage(el, orientation);
    var marginMm = orientation === "landscape" ? "6mm" : "8mm";
    document.getElementById("dynamic-print-page-style").textContent =
      "@page { size: A4 " + orientation + "; margin: " + marginMm + "; }\n" +
      "@media print { #" + templateId + " { zoom: " + scale + "; break-inside: avoid; page-break-inside: avoid; } }";
    var cleaned = false;
    var cleanup = function () {
      if (cleaned) return;
      cleaned = true;
      document.body.classList.remove("printing-custom-form");
    };
    window.addEventListener("afterprint", cleanup, { once: true });
    setTimeout(function () {
      window.print();
      setTimeout(cleanup, 1000);
    }, 150);
  }

  // --- MẪU 1: 15 CỘT ---
  window.loadAdminOTForm = function () {
    var ngay = document.getElementById("pc-ot-date").value || AppUtils.todayIso();
    var btn = document.getElementById("btn-pc-load-ot");
    btn.disabled = true;
    AppApi.call("getDailyOTForm", ngay, "all", session.maNV, state.scope)
      .then(function (data) {
        state.formOT15 = data.rows || [];
        renderPCOT15Table();
        toast("Đã tải " + state.formOT15.length + " nhân sự tăng ca (Công nhân + Văn phòng) ngày " + data.ngay);
      })
      .catch(function (err) { toast("Lỗi: " + err.message); })
      .finally(function () { btn.disabled = false; });
  };

  function renderPCOT15Table() {
    var tbody = document.getElementById("pc-ot-tbody");
    if (!state.formOT15.length) {
      tbody.innerHTML = '<tr><td colspan="14" class="empty">Không có công nhân nào tăng ca trong ngày đã chọn.</td></tr>';
      return;
    }
    tbody.innerHTML = state.formOT15.map(function (r, idx) {
      return (
        "<tr>" +
          "<td>" + (idx + 1) + "</td>" +
          "<td><b>" + AppUtils.escHtml(r.maNV) + "</b></td>" +
          "<td>" + AppUtils.escHtml(r.hoTen) + "</td>" +
          '<td><input value="' + AppUtils.escHtml(r.project) + '" oninput="editOT15(' + idx + ',\'project\',this.value)" style="min-width:85px"></td>' +
          '<td><input value="' + AppUtils.escHtml(r.costCenter) + '" oninput="editOT15(' + idx + ',\'costCenter\',this.value)" style="min-width:80px"></td>' +
          "<td>" + AppUtils.escHtml(r.ngay) + "</td>" +
          '<td><input type="time" value="' + AppUtils.escHtml(r.propFrom) + '" onchange="editOT15(' + idx + ',\'propFrom\',this.value)"></td>' +
          '<td><input type="time" value="' + AppUtils.escHtml(r.propTo) + '" onchange="editOT15(' + idx + ',\'propTo\',this.value)"></td>' +
          '<td><input type="time" value="' + AppUtils.escHtml(r.actFrom) + '" onchange="editOT15(' + idx + ',\'actFrom\',this.value)"></td>' +
          '<td><input type="time" value="' + AppUtils.escHtml(r.actTo) + '" onchange="editOT15(' + idx + ',\'actTo\',this.value)"></td>' +
          '<td><input type="number" step="0.5" value="' + r.totalHours + '" oninput="editOT15(' + idx + ',\'totalHours\',this.value)" style="width:68px"></td>' +
          '<td style="text-align:center"><input type="checkbox" ' + (r.nightShift ? "checked" : "") + ' onchange="editOT15(' + idx + ',\'nightShift\',this.checked)"></td>' +
          '<td><input value="' + AppUtils.escHtml(r.reason) + '" oninput="editOT15(' + idx + ',\'reason\',this.value)" style="min-width:170px"></td>' +
          '<td><button class="btn" style="min-height:30px;padding:2px 8px;" onclick="removeOT15(' + idx + ')">×</button></td>' +
        "</tr>"
      );
    }).join("");
  }

  window.editOT15 = function (idx, field, val) {
    var r = state.formOT15[idx];
    if (!r) return;
    if (field === "totalHours") r.totalHours = parseFloat(val) || 0;
    else if (field === "nightShift") r.nightShift = Boolean(val);
    else {
      r[field] = val;
      if (field === "actFrom" || field === "actTo") {
        r.totalHours = AppUtils.calcHours(r.actFrom, r.actTo, AppUtils.isSundayIso(r.ngayIso));
        renderPCOT15Table();
      }
    }
  };

  window.removeOT15 = function (idx) {
    state.formOT15.splice(idx, 1);
    renderPCOT15Table();
  };

  window.printAdminOTSheet = function () {
    if (!state.formOT15.length) {
      toast("Chưa có dữ liệu tăng ca để in! Hãy bấm Kéo dữ liệu trước.");
      return;
    }
    var ngay = document.getElementById("pc-ot-date").value || AppUtils.todayIso();
    document.getElementById("pc-pr-group").textContent = document.getElementById("pc-ot-group").value;
    document.getElementById("pc-pr-section").textContent = document.getElementById("pc-ot-section").value;
    document.getElementById("pc-pr-dept").textContent = document.getElementById("pc-ot-dept").value;
    document.getElementById("pc-pr-sign-suggest").textContent = document.getElementById("pc-sign-suggest").value;
    document.getElementById("pc-pr-sign-check").textContent = document.getElementById("pc-sign-check").value;
    document.getElementById("pc-pr-sign-head").textContent = document.getElementById("pc-sign-head").value;
    document.getElementById("pc-pr-sign-bod").textContent = document.getElementById("pc-sign-bod").value;

    document.getElementById("pc-pr-tbody").innerHTML = state.formOT15.map(function (r, idx) {
      return (
        "<tr>" +
          "<td>" + (idx + 1) + "</td><td>" + AppUtils.escHtml(r.maNV) + "</td>" +
          '<td style="text-align:left">' + AppUtils.escHtml(r.hoTen) + "</td>" +
          "<td>" + AppUtils.escHtml(r.project) + "</td><td>" + AppUtils.escHtml(r.costCenter) + "</td>" +
          "<td>" + AppUtils.escHtml(r.ngay) + "</td><td>" + AppUtils.escHtml(r.propFrom) + "</td><td>" + AppUtils.escHtml(r.propTo) + "</td>" +
          "<td>" + AppUtils.escHtml(r.actFrom) + "</td><td>" + AppUtils.escHtml(r.actTo) + "</td>" +
          "<td><b>" + AppUtils.formatHours(r.totalHours) + "</b></td><td>" + (r.nightShift ? "X" : "") + "</td>" +
          '<td style="text-align:left">' + AppUtils.escHtml(r.reason) + "</td><td>" + AppUtils.escHtml(r.ngay) + "</td><td></td>" +
        "</tr>"
      );
    }).join("");

    AppApi.call("saveDailyOTAdjustments", ngay, state.formOT15, state.scope)
      .catch(function () {})
      .finally(function () { printCustomTemplate("pc-print-ot15", "landscape"); });
  };

  // --- MẪU 2: GIẤY XÁC NHẬN CÔNG ---
  function findWorkerByPick(val) {
    var code = String(val || "").split("-")[0].trim();
    return state.workers.find(function (w) { return w.maNV === code; }) || null;
  }

  window.onPickXncEmployee = function (val) {
    var w = findWorkerByPick(val);
    if (!w) return;
    document.getElementById("pc-xnc-hoten").value = w.hoTen;
    document.getElementById("pc-xnc-chucvu").value = w.viTri || "CÔNG NHÂN";
    document.getElementById("pc-xnc-bophan").value = w.xuongPhong || w.toNhom || "PHÒNG KHO";
    document.getElementById("pc-xnc-sign1").value = w.hoTen;
  };

  function renderPCXncTable() {
    document.getElementById("pc-xnc-tbody").innerHTML = state.formXnc.map(function (r, idx) {
      return (
        "<tr>" +
          "<td>" + (idx + 1) + "</td>" +
          '<td><input type="date" value="' + AppUtils.escHtml(r.ngay) + '" onchange="editPCXnc(' + idx + ',\'ngay\',this.value)"></td>' +
          "<td>" + AppUtils.escHtml(AppUtils.getWeekdayVi(r.ngay)) + "</td>" +
          '<td><input type="time" value="' + AppUtils.escHtml(r.gioVao) + '" onchange="editPCXnc(' + idx + ',\'gioVao\',this.value)"></td>' +
          '<td><input type="time" value="' + AppUtils.escHtml(r.gioRa) + '" onchange="editPCXnc(' + idx + ',\'gioRa\',this.value)"></td>' +
          '<td><input value="' + AppUtils.escHtml(r.lyDo) + '" oninput="editPCXnc(' + idx + ',\'lyDo\',this.value)"></td>' +
          '<td><input value="' + AppUtils.escHtml(r.bangChung) + '" oninput="editPCXnc(' + idx + ',\'bangChung\',this.value)"></td>' +
          '<td><button class="btn" style="min-height:30px;padding:2px 8px;" onclick="removePCXnc(' + idx + ')">×</button></td>' +
        "</tr>"
      );
    }).join("");
  }

  window.addPCXncRow = function () {
    state.formXnc.push({ ngay: AppUtils.todayIso(), gioVao: "07:30", gioRa: "16:30", lyDo: "Quên quẹt vân tay", bangChung: "" });
    renderPCXncTable();
  };
  window.editPCXnc = function (idx, f, v) { if (state.formXnc[idx]) { state.formXnc[idx][f] = v; if (f === "ngay") renderPCXncTable(); } };
  window.removePCXnc = function (idx) { if (state.formXnc.length > 1) { state.formXnc.splice(idx, 1); renderPCXncTable(); } };

  window.printPCGiayXacNhanCong = function () {
    document.getElementById("pc-pr-xnc-header-date").textContent = document.getElementById("pc-xnc-header-date").value;
    document.getElementById("pc-pr-xnc-hoten").textContent = document.getElementById("pc-xnc-hoten").value;
    document.getElementById("pc-pr-xnc-chucvu").textContent = document.getElementById("pc-xnc-chucvu").value;
    document.getElementById("pc-pr-xnc-bophan").textContent = document.getElementById("pc-xnc-bophan").value;
    document.getElementById("pc-pr-xnc-sign-date").textContent = document.getElementById("pc-xnc-sign-date").value;
    document.getElementById("pc-pr-xnc-sign1").textContent = document.getElementById("pc-xnc-sign1").value;
    document.getElementById("pc-pr-xnc-sign2").textContent = document.getElementById("pc-xnc-sign2").value;
    document.getElementById("pc-pr-xnc-sign3").textContent = document.getElementById("pc-xnc-sign3").value;
    document.getElementById("pc-pr-xnc-sign4").textContent = document.getElementById("pc-xnc-sign4").value;
    document.getElementById("pc-pr-xnc-tongngay").textContent = AppUtils.pad2(state.formXnc.length);
    document.getElementById("pc-pr-xnc-tbody").innerHTML = state.formXnc.map(function (r, idx) {
      return (
        "<tr>" +
          '<td style="text-align:center">' + (idx + 1) + "</td>" +
          '<td style="text-align:center">' + AppUtils.escHtml(AppUtils.formatDisplayDate(r.ngay)) + "</td>" +
          '<td style="text-align:center">' + AppUtils.escHtml(AppUtils.getWeekdayVi(r.ngay)) + "</td>" +
          '<td style="text-align:center">' + AppUtils.escHtml(r.gioVao) + "</td>" +
          '<td style="text-align:center">' + AppUtils.escHtml(r.gioRa) + "</td>" +
          "<td>" + AppUtils.escHtml(r.lyDo) + "</td><td>" + AppUtils.escHtml(r.bangChung) + "</td>" +
        "</tr>"
      );
    }).join("");
    printCustomTemplate("pc-print-xnc", "portrait");
  };

  // --- MẪU 3: ĐƠN GIẢI TRÌNH > 40H ---
  window.loadPCGiaiTrinhData = function () {
    var month = document.getElementById("pc-gt-month").value || state.currentMonth;
    var minH = parseFloat(document.getElementById("pc-gt-min").value) || 0;
    var btn = document.getElementById("btn-pc-load-gt");
    btn.disabled = true;
    AppApi.call("getOver40Report", month, minH, state.scope)
      .then(function (data) {
        state.formGt = data.rows || [];
        renderPCGtTable();
        toast("Đã tổng hợp " + state.formGt.length + " công nhân.");
      })
      .catch(function (err) { toast("Lỗi: " + err.message); })
      .finally(function () { btn.disabled = false; });
  };

  function renderPCGtTable() {
    var tbody = document.getElementById("pc-gt-tbody");
    if (!state.formGt.length) {
      tbody.innerHTML = '<tr><td colspan="9" class="empty">Chưa có công nhân đạt điều kiện lọc.</td></tr>';
      return;
    }
    tbody.innerHTML = state.formGt.map(function (r, idx) {
      var tong = AppUtils.round2((parseFloat(r.gioThuong) || 0) + (parseFloat(r.gioCN) || 0));
      return (
        "<tr>" +
          "<td>" + (idx + 1) + "</td>" +
          '<td><input value="' + AppUtils.escHtml(r.maNV) + '" oninput="editPCGt(' + idx + ',\'maNV\',this.value)" style="width:85px"></td>' +
          '<td><input value="' + AppUtils.escHtml(r.hoTen) + '" oninput="editPCGt(' + idx + ',\'hoTen\',this.value)" style="min-width:150px"></td>' +
          '<td><input value="' + AppUtils.escHtml(r.viTri) + '" oninput="editPCGt(' + idx + ',\'viTri\',this.value)" style="min-width:140px"></td>' +
          '<td><input value="' + AppUtils.escHtml(r.lyDo) + '" oninput="editPCGt(' + idx + ',\'lyDo\',this.value)" style="min-width:190px"></td>' +
          '<td><input type="number" step="0.5" value="' + r.gioThuong + '" oninput="editPCGt(' + idx + ',\'gioThuong\',this.value)" style="width:72px"></td>' +
          '<td><input type="number" step="0.5" value="' + r.gioCN + '" oninput="editPCGt(' + idx + ',\'gioCN\',this.value)" style="width:72px"></td>' +
          '<td><b id="pc-gt-total-' + idx + '">' + AppUtils.formatHours(tong) + "</b></td>" +
          '<td><button class="btn" style="min-height:30px;padding:2px 8px;" onclick="removePCGt(' + idx + ')">×</button></td>' +
        "</tr>"
      );
    }).join("");
  }

  window.addPCGiaiTrinhRow = function () {
    state.formGt.push({ maNV: "", hoTen: "", viTri: "Công nhân", lyDo: "Đáp ứng tiến độ sản xuất", gioThuong: 0, gioCN: 0, tongGio: 0 });
    renderPCGtTable();
  };
  window.editPCGt = function (idx, f, v) {
    if (!state.formGt[idx]) return;
    state.formGt[idx][f] = (f === "gioThuong" || f === "gioCN") ? (parseFloat(v) || 0) : v;
    if (f === "gioThuong" || f === "gioCN") {
      var r = state.formGt[idx];
      var tong = AppUtils.round2((parseFloat(r.gioThuong) || 0) + (parseFloat(r.gioCN) || 0));
      r.tongGio = tong;
      var totalEl = document.getElementById("pc-gt-total-" + idx);
      if (totalEl) totalEl.textContent = AppUtils.formatHours(tong);
    }
  };
  window.removePCGt = function (idx) { state.formGt.splice(idx, 1); renderPCGtTable(); };

  window.printPCDonGiaiTrinh = function () {
    if (!state.formGt.length) {
      toast("Chưa có danh sách nhân sự trong đơn giải trình để in!");
      return;
    }
    var m = document.getElementById("pc-gt-month").value || state.currentMonth;
    var p = m.split("-");
    document.getElementById("pc-pr-gt-header-date").textContent = document.getElementById("pc-gt-header-date").value;
    document.getElementById("pc-pr-gt-subtitle").textContent = "V/v: Công nhân có số giờ tăng ca trên 40 giờ trong tháng " + p[1] + "/" + p[0];
    var nd = document.getElementById("pc-gt-noidung").value.trim();
    document.getElementById("pc-pr-gt-noidung").innerHTML = nd
      ? AppUtils.escHtml(nd)
      : "<i>(lý do bố trí công nhân tăng ca + đính kèm danh sách công việc nếu có)</i>";
    document.getElementById("pc-pr-gt-sign1").textContent = document.getElementById("pc-gt-sign1").value;
    document.getElementById("pc-pr-gt-sign2").textContent = document.getElementById("pc-gt-sign2").value;
    document.getElementById("pc-pr-gt-sign3").textContent = document.getElementById("pc-gt-sign3").value;
    document.getElementById("pc-pr-gt-sign4").textContent = document.getElementById("pc-gt-sign4").value;
    document.getElementById("pc-pr-gt-tbody").innerHTML = state.formGt.map(function (r, idx) {
      var tong = AppUtils.round2((parseFloat(r.gioThuong) || 0) + (parseFloat(r.gioCN) || 0));
      return (
        "<tr>" +
          "<td>" + (idx + 1) + "</td><td>" + AppUtils.escHtml(r.maNV) + "</td>" +
          '<td style="text-align:left">' + AppUtils.escHtml(r.hoTen) + "</td>" +
          '<td style="text-align:left">' + AppUtils.escHtml(r.viTri) + "</td>" +
          '<td style="text-align:left">' + AppUtils.escHtml(r.lyDo) + "</td>" +
          "<td>" + AppUtils.formatHours(r.gioThuong) + "</td><td>" + AppUtils.formatHours(r.gioCN) + "</td>" +
          "<td><b>" + AppUtils.formatHours(tong) + "</b></td>" +
        "</tr>"
      );
    }).join("");
    printCustomTemplate("pc-print-giaitrinh", "portrait");
  };

  // --- MẪU 4: TĂNG CA CÁ NHÂN ---
  window.onPickCnEmployee = function (val) {
    var w = findWorkerByPick(val);
    if (!w) return;
    document.getElementById("pc-cn-vitri").value = w.viTri || "Công nhân";
    document.getElementById("pc-cn-phong").value = w.xuongPhong || w.toNhom || "PHÒNG KHO";
  };

  window.loadPCCaNhanData = function () {
    var empVal = document.getElementById("pc-cn-emp").value.trim();
    var code = empVal.split("-")[0].trim();
    var month = document.getElementById("pc-cn-month").value || state.currentMonth;
    if (!code) { toast("Vui lòng chọn hoặc nhập mã công nhân!"); return; }

    var btn = document.getElementById("btn-pc-load-cn");
    btn.disabled = true;
    AppApi.call("getPersonalOTForm", code, month, state.scope)
      .then(function (data) {
        state.formCn = data.rows || [];
        if (data.employee) {
          document.getElementById("pc-cn-vitri").value = data.employee.viTri || "Công nhân";
          document.getElementById("pc-cn-phong").value = data.employee.xuongPhong || "PHÒNG KHO";
        }
        renderPCCnTable();
      })
      .catch(function (err) { toast("Lỗi: " + err.message); })
      .finally(function () { btn.disabled = false; });
  };

  function renderPCCnTable() {
    var tbody = document.getElementById("pc-cn-tbody");
    if (!state.formCn.length) {
      tbody.innerHTML = '<tr><td colspan="7" class="empty">Không có ngày tăng ca nào trong tháng này.</td></tr>';
      return;
    }
    tbody.innerHTML = state.formCn.map(function (r, idx) {
      return (
        "<tr>" +
          "<td>" + AppUtils.escHtml(r.ngay) + "</td><td>" + AppUtils.escHtml(r.thu) + "</td>" +
          '<td><input value="' + AppUtils.escHtml(r.noiDung) + '" oninput="editPCCn(' + idx + ',\'noiDung\',this.value)" style="min-width:200px"></td>' +
          '<td><input type="time" value="' + AppUtils.escHtml(r.tuGio) + '" onchange="editPCCn(' + idx + ',\'tuGio\',this.value)"></td>' +
          '<td><input type="time" value="' + AppUtils.escHtml(r.denGio) + '" onchange="editPCCn(' + idx + ',\'denGio\',this.value)"></td>' +
          '<td><input type="number" step="0.5" value="' + r.gioThuong + '" oninput="editPCCn(' + idx + ',\'gioThuong\',this.value)" style="width:72px"></td>' +
          '<td><input type="number" step="0.5" value="' + r.gioCN + '" oninput="editPCCn(' + idx + ',\'gioCN\',this.value)" style="width:72px"></td>' +
        "</tr>"
      );
    }).join("");
  }

  window.editPCCn = function (idx, f, v) {
    var r = state.formCn[idx];
    if (!r) return;
    if (f === "gioThuong" || f === "gioCN") r[f] = parseFloat(v) || 0;
    else {
      r[f] = v;
      if (f === "tuGio" || f === "denGio") {
        var h = AppUtils.calcHours(r.tuGio, r.denGio, Boolean(r.isSunday));
        if (r.isSunday) { r.gioCN = h; r.gioThuong = 0; }
        else { r.gioThuong = h; r.gioCN = 0; }
        renderPCCnTable();
      }
    }
  };

  window.printPCCaNhanSheet = function () {
    var empRaw = document.getElementById("pc-cn-emp").value.trim();
    var code = empRaw.split("-")[0].trim();
    if (!code) {
      toast("Vui lòng chọn hoặc nhập mã nhân sự trước khi in!");
      return;
    }
    if (!state.formCn.length) {
      toast("Chưa có dữ liệu tăng ca cá nhân để in! Hãy bấm Kéo dữ liệu trước.");
      return;
    }
    var w = findWorkerByPick(empRaw) || { maNV: code, hoTen: empRaw };
    var month = document.getElementById("pc-cn-month").value || state.currentMonth;
    var p = month.split("-");

    document.getElementById("pc-pr-cn-thang").textContent = p[1];
    document.getElementById("pc-pr-cn-nam").textContent = p[0];
    document.getElementById("pc-pr-cn-hoten").textContent = w.hoTen || code;
    document.getElementById("pc-pr-cn-manv").textContent = code;
    document.getElementById("pc-pr-cn-vitri").textContent = document.getElementById("pc-cn-vitri").value;
    document.getElementById("pc-pr-cn-phong").textContent = document.getElementById("pc-cn-phong").value;
    document.getElementById("pc-pr-cn-ky-ten").textContent = w.hoTen || "";
    var d = new Date();
    document.getElementById("pc-pr-cn-ngay-in").textContent =
      "Vũng Tàu, ngày " + AppUtils.pad2(d.getDate()) + " tháng " + AppUtils.pad2(d.getMonth() + 1) + " năm " + d.getFullYear();

    var tThuong = 0, tCN = 0;
    document.getElementById("pc-pr-cn-tbody").innerHTML = state.formCn.map(function (r) {
      tThuong += parseFloat(r.gioThuong) || 0;
      tCN += parseFloat(r.gioCN) || 0;
      return (
        "<tr>" +
          "<td>" + AppUtils.escHtml(r.ngay) + "</td><td>" + AppUtils.escHtml(r.thu) + "</td>" +
          '<td style="text-align:left">' + AppUtils.escHtml(r.noiDung) + "</td>" +
          "<td>" + AppUtils.escHtml(r.tuGio) + "</td><td>" + AppUtils.escHtml(r.denGio) + "</td>" +
          "<td>" + (r.gioThuong > 0 ? AppUtils.formatHours(r.gioThuong) : "") + "</td>" +
          "<td>" + (r.gioCN > 0 ? AppUtils.formatHours(r.gioCN) : "") + "</td>" +
        "</tr>"
      );
    }).join("");
    document.getElementById("pc-pr-cn-tong-thuong").textContent = AppUtils.formatHours(tThuong);
    document.getElementById("pc-pr-cn-tong-cn").textContent = AppUtils.formatHours(tCN);

    AppApi.call("savePersonalOTAdjustments", code, month, state.formCn, state.scope)
      .catch(function () {})
      .finally(function () { printCustomTemplate("pc-print-canhan", "portrait"); });
  };

  // --------------------------------------------------------------------------
  // XUẤT CSV & IN TRANG HIỆN TẠI
  // --------------------------------------------------------------------------
  window.exportData = function (section) {
    if (section === "dashboard") {
      AppUtils.downloadCsv(
        "lich-su-cong-nhan-" + AppUtils.todayIso() + ".csv",
        ["Ngày", "Mã NV", "Họ tên", "Phân loại", "Chi tiết", "Ghi chú"],
        state.filteredLogs.map(function (l) { return [l.ngay, l.maNV, l.hoTen, l.loai, l.chiTiet, l.ghiChu]; })
      );
    } else {
      AppUtils.downloadCsv(
        "danh-sach-cong-nhan-" + AppUtils.todayIso() + ".csv",
        ["Mã NV", "Họ tên", "Xưởng/Phòng", "Tổ nhóm", "Vị trí", "Trạng thái"],
        state.filteredHR.map(function (w) { return [w.maNV, w.hoTen, w.xuongPhong, w.toNhom, w.viTri, w.trangThai]; })
      );
    }
    toast("Đã xuất tệp CSV!");
  };

  window.exportOverviewCSV = function () {
    if (!state.monthData) return;
    var list = filterMonthEmployees("overview-search", "overview-dept", "overview-ot-filter");
    AppUtils.downloadCsv(
      "tong-hop-cong-nhan-" + state.monthData.month + ".csv",
      ["STT", "Mã NV", "Họ tên", "Xưởng/Phòng", "Tổ nhóm", "Vị trí", "Ngày công HC", "TC Thường", "TC CN/Lễ", "Tổng giờ TC", "Công cơm"],
      list.map(function (e, i) {
        return [i + 1, e.maNV, e.hoTen, e.xuongPhong, e.toNhom, e.viTri, e.tongNgayCong, e.tongTCThuong, e.tongTCCN, e.tongGioTC, e.congCom];
      })
    );
    toast("Đã xuất CSV tổng hợp tháng " + state.monthData.month + "!");
  };

  window.printView = function () {
    document.body.classList.remove("printing-custom-form");
    document.getElementById("dynamic-print-page-style").textContent = "@page { size: A4 landscape; margin: 10mm; }";
    document.getElementById("print-caption").textContent =
      (TAB_TITLES[state.activeTab] || "") + " • Tháng " + state.currentMonth + " • In lúc " + new Date().toLocaleString("vi-VN");
    window.print();
  };

  initUI();
  window.loadDashboardData(false);
})();
