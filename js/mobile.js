(function () {
  "use strict";

  var session = AppAuth.requireMobileSession();
  if (!session) return;

  var state = {
    session: session,
    scope: session.scope || (session.role === "office" ? "staff" : "worker"),
    profile: null,
    workers: [],
    historyCache: {},
    personalOTRows: [],
    adminOTRows: [],
    xncRows: [],
    gtRows: []
  };

  var toastTimer = null;

  function showToast(msg, isError) {
    var el = document.getElementById("app-toast");
    if (!el) return;
    el.textContent = msg;
    el.style.background = isError ? "#b91c1c" : "#172033";
    el.classList.remove("d-none");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.add("d-none");
    }, 3600);
  }

  function isManager() {
    return state.session.role === "admin" || state.session.role === "quanly" || state.session.role === "leader";
  }

  function initDefaults() {
    var today = AppUtils.todayIso();
    var month = AppUtils.currentMonthKey();

    document.getElementById("cc-ngay").value = today;
    document.getElementById("tc-ngay").value = today;
    document.getElementById("ls-thang").value = month;
    document.getElementById("xuat-thang").value = month;
    document.getElementById("gt-thang").value = month;
    document.getElementById("adm-phieu-ngay").value = today;
    document.getElementById("extra-date").value = today;

    var d = new Date();
    var dayStr = AppUtils.pad2(d.getDate());
    var monStr = AppUtils.pad2(d.getMonth() + 1);
    var yrStr = String(d.getFullYear());
    document.getElementById("xnc-ngay-ky").value = "Ngày " + dayStr + " tháng " + monStr + " năm " + yrStr;
    document.getElementById("gt-ngay-header").value = "Rạch Dừa, ngày " + dayStr + " tháng " + monStr + " năm " + yrStr;

    if (AppAuth.isDemoMode()) {
      document.getElementById("demo-banner").classList.remove("d-none");
    }

    if (state.session.role === "admin") {
      document.getElementById("btn-back-admin").classList.remove("d-none");
    }
    if (state.session.role === "admin" || state.session.role === "quanly") {
      document.getElementById("btn-back-pc").classList.remove("d-none");
    }

    renderSessionHeader(state.session);
    applyRoleUI();
    updateEstimatedOT();

    // Khởi tạo 1 dòng mặc định cho Giấy Xác Nhận Công
    state.xncRows = [{ ngay: today, gioVao: "07:30", gioRa: "16:30", lyDo: "Quên quẹt vân tay", bangChung: "Xác nhận của Tổ trưởng" }];
    renderXncRows();
  }

  function renderSessionHeader(info) {
    document.getElementById("user-name").textContent = info.hoTen || info.maNV;
    document.getElementById("user-manv").textContent = info.maNV;
    document.getElementById("user-role-text").textContent = info.roleLabel || (info.role === "admin" ? "Quản trị" : (info.role === "leader" ? "Tổ trưởng" : "Công nhân"));
    document.getElementById("user-avatar").textContent = AppUtils.initials(info.hoTen || info.maNV);
    document.getElementById("hero-greeting").textContent = "Xin chào, " + (info.hoTen || info.maNV) + "!";
    document.getElementById("role-badge-display").textContent = "Quyền: " + (info.roleLabel || "Công nhân");

    document.getElementById("xnc-hoten").value = info.hoTen || "";
    document.getElementById("xnc-chucvu").value = info.viTri || "CÔNG NHÂN";
    document.getElementById("xnc-bophan").value = info.xuongPhong || info.toNhom || "PHÒNG KHO";
    document.getElementById("xnc-sign-1").value = info.hoTen || "";
  }

  function applyRoleUI() {
    var isStaff = state.scope === "staff";
    if (isStaff) {
      document.getElementById("brand-scope-sub").textContent = "Khối Nhân Viên";
      document.getElementById("topbar-eyebrow").textContent = "Cổng nhân viên văn phòng • Nhà máy Vũng Tàu";
      document.getElementById("hero-sub").textContent = "Báo nghỉ phép / không lương (NGHI PHEP-KL), đăng ký tăng ca (TANG CA) và xuất các biểu mẫu chuẩn Đại Dũng.";
      document.getElementById("tab-cc-label").textContent = "Báo nghỉ";
      document.getElementById("cc-section-title").innerHTML = '<i class="fas fa-calendar-minus me-1"></i> Báo Nghỉ Phép / Nghỉ Không Lương';
      document.getElementById("side-note-title").innerHTML = '<i class="fas fa-shield-halved me-1"></i> Đồng bộ Sheet Nhân viên';
      document.getElementById("side-note-desc").textContent = "Dữ liệu tăng ca và nghỉ phép được ghi thẳng vào tab TANG CA & NGHI PHEP-KL.";
      document.getElementById("cc-ca-wrap").classList.add("d-none");
      document.getElementById("tc-ca-wrap").classList.add("d-none");
      document.getElementById("cc-hours-wrap").classList.add("d-none");
      document.getElementById("cc-leave").innerHTML =
        '<option value="PP" selected>PP — Nghỉ phép năm cả ngày (8h)</option>' +
        '<option value="P">P — Nghỉ phép năm nửa ngày (4h)</option>' +
        '<option value="KL">KL — Nghỉ không lương (8h)</option>' +
        '<option value="OM">OM — Nghỉ ốm (8h)</option>' +
        '<option value="CLEAR">Xóa ghi nhận nghỉ ngày này</option>';
      document.getElementById("btn-cc").textContent = "Gửi Báo Nghỉ";
      document.getElementById("tc-tugio").value = "17:00";
      document.getElementById("tc-dengio").value = "19:00";
      document.getElementById("ls-tong-cong-label").textContent = "Ngày nghỉ";
    }

    if (isManager()) {
      document.getElementById("cc-leader-box").classList.remove("d-none");
      document.getElementById("leader-select-container").classList.remove("d-none");
    } else {
      document.getElementById("card-phieu-gt").classList.add("d-none");
      document.getElementById("adm-phieu-chedo").value = "single";
      document.getElementById("adm-phieu-chedo").disabled = true;
    }
  }

  function applyBootstrap(boot) {
    if (!boot) return;
    if (boot.profile) {
      state.profile = boot.profile;
      renderSessionHeader(Object.assign({}, state.session, boot.profile));
      if (boot.profile.todayFingerprint && boot.profile.todayFingerprint.cacLuotQuet) {
        var badge = document.getElementById("cc-fingerprint-badge");
        badge.innerHTML = '<i class="fas fa-fingerprint text-success me-1"></i> Vân tay hôm nay: <b>' + AppUtils.escHtml(boot.profile.todayFingerprint.cacLuotQuet) + "</b>";
        badge.classList.remove("d-none");
      }
    }
    if (Array.isArray(boot.workers) && boot.workers.length) {
      state.workers = boot.workers;
      populateWorkerSelects();
    }
    if (boot.defaultMonth && !state.historyCache[boot.defaultMonth]) {
      document.getElementById("ls-thang").value = boot.defaultMonth;
      document.getElementById("xuat-thang").value = boot.defaultMonth;
      document.getElementById("gt-thang").value = boot.defaultMonth;
    }
    if (boot.history && boot.history.month) {
      state.historyCache[boot.history.month] = boot.history;
    }
  }

  function loadInitialData(force) {
    AppApi.fetchSWR(
      "mobile_boot_" + state.scope + "_" + state.session.maNV,
      "getMobileBootstrap",
      [state.session.maNV, "", state.scope],
      applyBootstrap,
      { force: Boolean(force) }
    ).catch(function (err) {
      if (err && /Hành động không hợp lệ:\s*getMobileBootstrap/i.test(err.message || "")) {
        AppApi.call("getWorkerProfile", state.session.maNV, state.scope)
          .then(function (profile) { applyBootstrap({ profile: profile }); })
          .catch(function (e2) { showToast("Không tải được dữ liệu: " + e2.message, true); });
        if (isManager()) {
          AppApi.call("getWorkerDirectory", state.scope)
            .then(function (list) { applyBootstrap({ workers: list }); })
            .catch(function () {});
        }
        return;
      }
      if (!state.profile) showToast("Không tải được dữ liệu: " + err.message, true);
    });
  }

  function populateWorkerSelects() {
    var ids = ["cc-nhanvien", "tc-nhanvien", "extra-emp-select"];
    ids.forEach(function (id) {
      var sel = document.getElementById(id);
      if (!sel) return;
      var firstOpt = sel.options[0] ? sel.options[0].outerHTML : '<option value="">-- Chính tôi --</option>';
      var html = firstOpt;
      state.workers.forEach(function (w) {
        html += '<option value="' + AppUtils.escHtml(w.maNV) + '">' + AppUtils.escHtml(w.maNV + " — " + w.hoTen + " (" + (w.toNhom || w.xuongPhong || "KHO") + ")") + "</option>";
      });
      sel.innerHTML = html;
    });
  }

  // --------------------------------------------------------------------------
  // ĐIỀU HƯỚNG TAB
  // --------------------------------------------------------------------------
  window.switchTab = function (tab) {
    ["chamcong", "tangca", "lichsu", "phieu"].forEach(function (t) {
      document.getElementById("sec-" + t).classList.toggle("d-none", t !== tab);
      document.getElementById("tab-" + t).classList.toggle("active", t === tab);
    });
    if (tab === "lichsu") {
      window.loadHistory();
    }
    if (tab === "phieu") {
      window.backToPhieuSelector();
    }
  };

  window.openLogoutModal = function () {
    bootstrap.Modal.getOrCreateInstance(document.getElementById("modalLogoutConfirm")).show();
  };

  window.thucHienDangXuat = function () {
    AppAuth.logout();
  };

  // --------------------------------------------------------------------------
  // TAB 1: CHẤM CÔNG
  // --------------------------------------------------------------------------
  window.onChangeLeaveMode = function () {
    var wrap = document.getElementById("cc-hours-wrap");
    if (state.scope === "staff") {
      wrap.classList.add("d-none");
      return;
    }
    var lv = document.getElementById("cc-leave").value;
    if (lv && lv !== "P") {
      wrap.classList.add("d-none");
    } else {
      wrap.classList.remove("d-none");
      document.getElementById("cc-sogio").value = lv === "P" ? "4" : "8";
    }
  };

  window.submitXacNhanCong = function () {
    var btn = document.getElementById("btn-cc");
    var ngay = document.getElementById("cc-ngay").value;
    if (!ngay) {
      showToast("Vui lòng chọn ngày làm việc!", true);
      return;
    }

    var targetMaNV = (isManager() && document.getElementById("cc-nhanvien").value) || state.session.maNV;
    var leaveCode = document.getElementById("cc-leave").value;
    var rawHours = parseFloat(document.getElementById("cc-sogio").value);
    var soGioCong = (state.scope === "staff" || (leaveCode && leaveCode !== "P"))
      ? 0
      : (Number.isFinite(rawHours) ? rawHours : 8);
    if (soGioCong < 0 || soGioCong > 24) {
      showToast("Số giờ công phải nằm trong khoảng 0 – 24 giờ!", true);
      return;
    }
    var payload = {
      scope: state.scope,
      maNV: targetMaNV,
      ngay: ngay,
      ca: state.scope === "staff" ? "VP" : document.getElementById("cc-ca").value,
      leaveCode: leaveCode,
      soGioCong: soGioCong,
      duAn: document.getElementById("cc-duan").value.trim(),
      ghiChu: document.getElementById("cc-ghichu").value.trim(),
      pcCaDem: document.getElementById("cc-pc-cadem").checked,
      pcNgoaiTroi: document.getElementById("cc-pc-ngoaitroi").checked
    };

    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin me-2"></i> ' + (state.scope === "staff" ? "Đang lưu vào NGHI PHEP-KL..." : "Đang lưu vào NHAP CONG...");

    AppApi.call("submitAttendance", payload)
      .then(function (res) {
        showToast((res && res.message) || "Đã lưu thành công!");
        document.getElementById("cc-ghichu").value = "";
        state.historyCache = {};
      })
      .catch(function (err) {
        showToast("Lỗi chấm công: " + err.message, true);
      })
      .finally(function () {
        btn.disabled = false;
        btn.textContent = state.scope === "staff" ? "Gửi Báo Nghỉ" : "Gửi Chấm Công";
      });
  };

  // --------------------------------------------------------------------------
  // TAB 2: ĐĂNG KÝ TĂNG CA
  // --------------------------------------------------------------------------
  window.updateEstimatedOT = function () {
    var ngay = document.getElementById("tc-ngay").value;
    var s = document.getElementById("tc-tugio").value;
    var e = document.getElementById("tc-dengio").value;
    var h = AppUtils.calcHours(s, e, AppUtils.isSundayIso(ngay));
    document.getElementById("tc-est-hours").textContent = AppUtils.formatHours(h) + "h";
  };

  window.submitTangCa = function () {
    var btn = document.getElementById("btn-tc");
    var ngay = document.getElementById("tc-ngay").value;
    var tuGio = document.getElementById("tc-tugio").value;
    var denGio = document.getElementById("tc-dengio").value;
    var noiDung = document.getElementById("tc-noidung").value.trim();

    if (!ngay || !tuGio || !denGio) {
      showToast("Vui lòng nhập đầy đủ ngày và khung giờ tăng ca!", true);
      return;
    }
    if (AppUtils.calcHours(tuGio, denGio, AppUtils.isSundayIso(ngay)) <= 0) {
      showToast("Giờ kết thúc phải khác giờ bắt đầu!", true);
      return;
    }
    if (!noiDung) {
      showToast("Vui lòng nhập nội dung công việc tăng ca!", true);
      return;
    }

    var targetMaNV = (isManager() && document.getElementById("tc-nhanvien").value) || state.session.maNV;
    var payload = {
      scope: state.scope,
      maNV: targetMaNV,
      ngay: ngay,
      ca: state.scope === "staff" ? "VP" : document.getElementById("tc-ca").value,
      tuGio: tuGio,
      denGio: denGio,
      duAn: document.getElementById("tc-duan").value.trim() || "Chung",
      costCenter: document.getElementById("tc-costcenter").value.trim() || "Chung",
      noiDung: noiDung,
      caDem: document.getElementById("tc-cadem").checked,
      pcDen0h: document.getElementById("tc-pc-0h").checked,
      pcNgoaiTroi: document.getElementById("tc-pc-ngoaitroi").checked,
      nguoiGui: state.session.maNV
    };

    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin me-2"></i> Đang gửi tăng ca...';

    AppApi.call("submitOvertime", payload)
      .then(function (res) {
        showToast((res && res.message) || "Đã đăng ký tăng ca thành công!");
        document.getElementById("tc-noidung").value = "";
        state.historyCache = {};
      })
      .catch(function (err) {
        showToast("Lỗi đăng ký tăng ca: " + err.message, true);
      })
      .finally(function () {
        btn.disabled = false;
        btn.textContent = "Gửi Đăng Ký Tăng Ca";
      });
  };

  // --------------------------------------------------------------------------
  // TAB 3: LỊCH SỬ & VÂN TAY
  // --------------------------------------------------------------------------
  function renderHistoryData(data) {
    var container = document.getElementById("ls-danh-sach");
    document.getElementById("ls-tong-cong").textContent = AppUtils.formatHours(data.tongNgayCong) + " ngày";
    document.getElementById("ls-tong-tc").textContent = AppUtils.formatHours(data.tongGioTC) + "h";

    if (!data.items || !data.items.length) {
      container.innerHTML = '<div class="text-center text-muted py-4">Chưa có ghi nhận công hoặc tăng ca trong tháng này.</div>';
      return;
    }

    container.innerHTML = data.items.map(function (it) {
      var badges = "";
      if (it.gioHC > 0) {
        badges += '<span class="badge-cc me-1">HC: ' + AppUtils.formatHours(it.gioHC) + "h (" + AppUtils.escHtml(it.ca) + ")</span>";
      }
      if (it.leaveCode) {
        badges += '<span class="badge bg-info-subtle text-info-emphasis me-1">' + AppUtils.escHtml(it.leaveCode) + "</span>";
      }
      if (it.gioTC > 0) {
        var timeLabel = (it.tuGio && it.denGio) ? (" " + it.tuGio + "–" + it.denGio) : "";
        badges += '<span class="badge-tc">TC: +' + AppUtils.formatHours(it.gioTC) + "h" + AppUtils.escHtml(timeLabel) + "</span>";
      }
      var vtHtml = it.handkey
        ? '<div class="small text-muted mt-1"><i class="fas fa-fingerprint text-success me-1"></i> Vân tay: <code>' + AppUtils.escHtml(it.handkey) + "</code></div>"
        : "";
      var noteHtml = it.noiDung
        ? '<div class="small text-secondary mt-1"><i class="fas fa-note-sticky me-1"></i> ' + AppUtils.escHtml(it.noiDung) + "</div>"
        : "";

      return (
        '<div class="history-item">' +
          '<div class="d-flex justify-content-between align-items-center flex-wrap gap-2">' +
            '<div class="fw-bold">' + AppUtils.escHtml(it.ngay) + ' <span class="text-muted fw-normal small">(' + AppUtils.escHtml(it.thu) + ")</span></div>" +
            "<div>" + badges + "</div>" +
          "</div>" +
          noteHtml +
          vtHtml +
        "</div>"
      );
    }).join("");
  }

  window.loadHistory = function () {
    var month = document.getElementById("ls-thang").value || AppUtils.currentMonthKey();
    var container = document.getElementById("ls-danh-sach");

    if (state.historyCache[month]) {
      renderHistoryData(state.historyCache[month]);
    } else {
      container.innerHTML = '<div class="text-center text-muted my-4"><i class="fas fa-spinner fa-spin me-1"></i> Đang tải dữ liệu tháng ' + AppUtils.escHtml(month) + "...</div>";
    }

    AppApi.fetchSWR(
      "mobile_hist_" + state.scope + "_" + state.session.maNV + "_" + month,
      "getWorkerHistory",
      [state.session.maNV, month, state.scope],
      function (data) {
        state.historyCache[month] = data;
        renderHistoryData(data);
      }
    ).catch(function (err) {
      if (!state.historyCache[month]) {
        container.innerHTML = '<div class="alert alert-danger small">' + AppUtils.escHtml(err.message) + "</div>";
      }
    });
  };

  // --------------------------------------------------------------------------
  // TAB 4: XUẤT PHIẾU (4 MẪU BIỂU)
  // --------------------------------------------------------------------------
  window.selectPhieuType = function (type) {
    document.getElementById("phieu-selector-view").classList.add("d-none");
    ["canhan", "xnc", "giaitrinh", "admin"].forEach(function (v) {
      document.getElementById("phieu-" + v + "-view").classList.toggle("d-none", v !== type);
    });
  };

  window.backToPhieuSelector = function () {
    document.getElementById("phieu-selector-view").classList.remove("d-none");
    ["canhan", "xnc", "giaitrinh", "admin"].forEach(function (v) {
      document.getElementById("phieu-" + v + "-view").classList.add("d-none");
    });
  };

  function triggerPrint(areaId, orientation) {
    ["print-area", "print-area-xnc", "print-area-giaitrinh", "print-area-admin"].forEach(function (id) {
      document.getElementById(id).classList.toggle("active-print-area", id === areaId);
    });
    var el = document.getElementById(areaId);
    var scale = AppUtils.fitPrintToSinglePage(el, orientation);
    var marginMm = orientation === "landscape" ? "6mm" : "8mm";
    document.getElementById("dynamic-print-page-style").textContent =
      "@page { margin: " + marginMm + "; size: A4 " + orientation + "; }\n" +
      "@media print { #" + areaId + " { zoom: " + scale + "; break-inside: avoid; page-break-inside: avoid; } }";
    setTimeout(function () { window.print(); }, 150);
  }

  // --- MẪU 1: BẢNG TÍNH TĂNG CA CÁ NHÂN ---
  window.xemThuPhieu = function () {
    var month = document.getElementById("xuat-thang").value || AppUtils.currentMonthKey();
    var btn = document.getElementById("btn-xuat-phieu");
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin me-2"></i> Đang kéo dữ liệu...';

    AppApi.call("getPersonalOTForm", state.session.maNV, month, state.scope)
      .then(function (data) {
        state.personalOTRows = data.rows || [];
        renderPersonalPreview();
        document.getElementById("preview-container").classList.remove("d-none");
      })
      .catch(function (err) {
        showToast("Lỗi tải phiếu: " + err.message, true);
      })
      .finally(function () {
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-search me-2"></i> Kéo dữ liệu &amp; Xem trước';
      });
  };

  function renderPersonalPreview() {
    var listEl = document.getElementById("preview-list");
    if (!state.personalOTRows.length) {
      listEl.innerHTML = '<div class="text-center text-muted small py-3">Không có ngày tăng ca nào trong tháng đã chọn.</div>';
      updatePersonalTotals();
      return;
    }

    listEl.innerHTML = state.personalOTRows.map(function (r, idx) {
      return (
        '<div class="item-edit-card">' +
          '<div class="d-flex justify-content-between align-items-center mb-2">' +
            '<b class="small">' + AppUtils.escHtml(r.ngay + " (" + r.thu + ")") + "</b>" +
            '<span class="badge bg-light text-dark border">' + AppUtils.escHtml(r.ca || "CA1") + "</span>" +
          "</div>" +
          '<div class="row g-2">' +
            '<div class="col-6"><label class="small text-muted">Từ giờ</label><input type="time" class="form-control form-control-sm" value="' + AppUtils.escHtml(r.tuGio) + '" onchange="updatePersonalRow(' + idx + ',\'tuGio\',this.value)"></div>' +
            '<div class="col-6"><label class="small text-muted">Đến giờ</label><input type="time" class="form-control form-control-sm" value="' + AppUtils.escHtml(r.denGio) + '" onchange="updatePersonalRow(' + idx + ',\'denGio\',this.value)"></div>' +
            '<div class="col-6"><label class="small text-muted">Giờ thường</label><input type="number" step="0.5" min="0" class="form-control form-control-sm" value="' + r.gioThuong + '" oninput="updatePersonalRow(' + idx + ',\'gioThuong\',this.value)"></div>' +
            '<div class="col-6"><label class="small text-muted">Giờ CN/Lễ</label><input type="number" step="0.5" min="0" class="form-control form-control-sm" value="' + r.gioCN + '" oninput="updatePersonalRow(' + idx + ',\'gioCN\',this.value)"></div>' +
            '<div class="col-12"><label class="small text-muted">Nội dung công việc</label><input type="text" class="form-control form-control-sm" value="' + AppUtils.escHtml(r.noiDung) + '" oninput="updatePersonalRow(' + idx + ',\'noiDung\',this.value)"></div>' +
          "</div>" +
        "</div>"
      );
    }).join("");
    updatePersonalTotals();
  }

  window.updatePersonalRow = function (idx, field, val) {
    var row = state.personalOTRows[idx];
    if (!row) return;
    if (field === "gioThuong" || field === "gioCN") {
      row[field] = parseFloat(val) || 0;
    } else {
      row[field] = val;
      if (field === "tuGio" || field === "denGio") {
        var hrs = AppUtils.calcHours(row.tuGio, row.denGio, Boolean(row.isSunday));
        if (row.isSunday) { row.gioCN = hrs; row.gioThuong = 0; }
        else { row.gioThuong = hrs; row.gioCN = 0; }
        renderPersonalPreview();
        return;
      }
    }
    updatePersonalTotals();
  };

  function updatePersonalTotals() {
    var tThuong = 0, tCN = 0;
    state.personalOTRows.forEach(function (r) {
      tThuong += parseFloat(r.gioThuong) || 0;
      tCN += parseFloat(r.gioCN) || 0;
    });
    document.getElementById("preview-tong-thuong").textContent = AppUtils.formatHours(tThuong);
    document.getElementById("preview-tong-cn").textContent = AppUtils.formatHours(tCN);
  }

  window.inPhieuThucTe = function () {
    if (!state.personalOTRows.length) {
      showToast("Không có dữ liệu tăng ca để in!", true);
      return;
    }
    var month = document.getElementById("xuat-thang").value || AppUtils.currentMonthKey();
    var parts = month.split("-");
    var info = Object.assign({}, state.session, state.profile || {});

    document.getElementById("pr-thang").textContent = parts[1];
    document.getElementById("pr-nam").textContent = parts[0];
    document.getElementById("pr-hoten").textContent = info.hoTen || info.maNV;
    document.getElementById("pr-manv").textContent = info.maNV;
    document.getElementById("pr-vitri").textContent = info.viTri || "Công nhân";
    document.getElementById("pr-phong").textContent = info.xuongPhong || "PHÒNG KHO";
    document.getElementById("pr-ky-ten").textContent = info.hoTen || "";

    var d = new Date();
    document.getElementById("pr-ngay-in").textContent =
      "Vũng Tàu, ngày " + AppUtils.pad2(d.getDate()) + " tháng " + AppUtils.pad2(d.getMonth() + 1) + " năm " + d.getFullYear();

    var tThuong = 0, tCN = 0;
    document.getElementById("pr-tbody").innerHTML = state.personalOTRows.map(function (r) {
      tThuong += parseFloat(r.gioThuong) || 0;
      tCN += parseFloat(r.gioCN) || 0;
      return (
        "<tr>" +
          "<td>" + AppUtils.escHtml(r.ngay) + "</td>" +
          "<td>" + AppUtils.escHtml(r.thu) + "</td>" +
          '<td style="text-align:left;">' + AppUtils.escHtml(r.noiDung) + "</td>" +
          "<td>" + AppUtils.escHtml(r.tuGio) + "</td>" +
          "<td>" + AppUtils.escHtml(r.denGio) + "</td>" +
          "<td>" + (r.gioThuong > 0 ? AppUtils.formatHours(r.gioThuong) : "") + "</td>" +
          "<td>" + (r.gioCN > 0 ? AppUtils.formatHours(r.gioCN) : "") + "</td>" +
        "</tr>"
      );
    }).join("");
    document.getElementById("pr-tong-thuong").textContent = AppUtils.formatHours(tThuong);
    document.getElementById("pr-tong-cn").textContent = AppUtils.formatHours(tCN);

    AppApi.call("savePersonalOTAdjustments", state.session.maNV, month, state.personalOTRows, state.scope)
      .catch(function () {})
      .finally(function () {
        triggerPrint("print-area", "portrait");
      });
  };

  // --- MẪU 2: GIẤY XÁC NHẬN NGÀY CÔNG ---
  function renderXncRows() {
    var box = document.getElementById("xnc-rows-container");
    document.getElementById("xnc-total-days").textContent = AppUtils.pad2(state.xncRows.length);
    box.innerHTML = state.xncRows.map(function (r, i) {
      return (
        '<div class="item-edit-card">' +
          '<div class="d-flex justify-content-between align-items-center mb-2">' +
            '<b class="small">Ngày #' + (i + 1) + "</b>" +
            (state.xncRows.length > 1 ? '<button type="button" class="btn btn-sm btn-outline-danger py-0 px-2" onclick="removeXncRow(' + i + ')">×</button>' : "") +
          "</div>" +
          '<div class="row g-2">' +
            '<div class="col-4"><label class="small text-muted">Ngày</label><input type="date" class="form-control form-control-sm" value="' + AppUtils.escHtml(r.ngay) + '" onchange="updateXncRow(' + i + ',\'ngay\',this.value)"></div>' +
            '<div class="col-4"><label class="small text-muted">Giờ vào</label><input type="time" class="form-control form-control-sm" value="' + AppUtils.escHtml(r.gioVao) + '" onchange="updateXncRow(' + i + ',\'gioVao\',this.value)"></div>' +
            '<div class="col-4"><label class="small text-muted">Giờ ra</label><input type="time" class="form-control form-control-sm" value="' + AppUtils.escHtml(r.gioRa) + '" onchange="updateXncRow(' + i + ',\'gioRa\',this.value)"></div>' +
            '<div class="col-6"><label class="small text-muted">Lý do</label><input type="text" class="form-control form-control-sm" value="' + AppUtils.escHtml(r.lyDo) + '" oninput="updateXncRow(' + i + ',\'lyDo\',this.value)"></div>' +
            '<div class="col-6"><label class="small text-muted">Bằng chứng</label><input type="text" class="form-control form-control-sm" value="' + AppUtils.escHtml(r.bangChung) + '" oninput="updateXncRow(' + i + ',\'bangChung\',this.value)"></div>' +
          "</div>" +
        "</div>"
      );
    }).join("");
  }

  window.addXncRow = function () {
    state.xncRows.push({ ngay: AppUtils.todayIso(), gioVao: "07:30", gioRa: "16:30", lyDo: "Quên chấm công", bangChung: "" });
    renderXncRows();
  };

  window.removeXncRow = function (idx) {
    state.xncRows.splice(idx, 1);
    renderXncRows();
  };

  window.updateXncRow = function (idx, field, val) {
    if (state.xncRows[idx]) state.xncRows[idx][field] = val;
  };

  window.inGiayXacNhanCong = function () {
    document.getElementById("pr-xnc-header-date").textContent = document.getElementById("xnc-ngay-header").value;
    document.getElementById("pr-xnc-hoten").textContent = document.getElementById("xnc-hoten").value;
    document.getElementById("pr-xnc-chucvu").textContent = document.getElementById("xnc-chucvu").value;
    document.getElementById("pr-xnc-bophan").textContent = document.getElementById("xnc-bophan").value;
    document.getElementById("pr-xnc-sign-date").textContent = document.getElementById("xnc-ngay-ky").value;
    document.getElementById("pr-xnc-sign1").textContent = document.getElementById("xnc-sign-1").value;
    document.getElementById("pr-xnc-sign2").textContent = document.getElementById("xnc-sign-2").value;
    document.getElementById("pr-xnc-sign3").textContent = document.getElementById("xnc-sign-3").value;
    document.getElementById("pr-xnc-sign4").textContent = document.getElementById("xnc-sign-4").value;
    document.getElementById("pr-xnc-tongngay").textContent = AppUtils.pad2(state.xncRows.length);

    document.getElementById("pr-xnc-tbody").innerHTML = state.xncRows.map(function (r, idx) {
      return (
        "<tr>" +
          '<td style="text-align:center;">' + (idx + 1) + "</td>" +
          '<td style="text-align:center;">' + AppUtils.escHtml(AppUtils.formatDisplayDate(r.ngay)) + "</td>" +
          '<td style="text-align:center;">' + AppUtils.escHtml(AppUtils.getWeekdayVi(r.ngay)) + "</td>" +
          '<td style="text-align:center;">' + AppUtils.escHtml(r.gioVao) + "</td>" +
          '<td style="text-align:center;">' + AppUtils.escHtml(r.gioRa) + "</td>" +
          "<td>" + AppUtils.escHtml(r.lyDo) + "</td>" +
          "<td>" + AppUtils.escHtml(r.bangChung) + "</td>" +
        "</tr>"
      );
    }).join("");

    triggerPrint("print-area-xnc", "portrait");
  };

  // --- MẪU 3: ĐƠN GIẢI TRÌNH > 40 GIỜ ---
  window.loadDonGiaiTrinh = function () {
    var month = document.getElementById("gt-thang").value || AppUtils.currentMonthKey();
    var minH = parseFloat(document.getElementById("gt-min-hours").value) || 0;
    var btn = document.getElementById("btn-load-gt");
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin me-1"></i> Đang tải...';

    AppApi.call("getOver40Report", month, minH, state.scope)
      .then(function (data) {
        state.gtRows = data.rows || [];
        renderGtRows();
      })
      .catch(function (err) {
        showToast("Lỗi tải đơn giải trình: " + err.message, true);
      })
      .finally(function () {
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-magnifying-glass me-1"></i> Kéo dữ liệu từ Sheet';
      });
  };

  function renderGtRows() {
    document.getElementById("gt-count").textContent = state.gtRows.length;
    var box = document.getElementById("gt-rows-container");
    if (!state.gtRows.length) {
      box.innerHTML = '<div class="text-center text-muted small py-3">Chưa có công nhân đạt mức lọc giờ tăng ca.</div>';
      return;
    }
    box.innerHTML = state.gtRows.map(function (r, idx) {
      return (
        '<div class="item-edit-card">' +
          '<div class="d-flex justify-content-between align-items-center mb-2">' +
            '<b class="small">' + (idx + 1) + ". " + AppUtils.escHtml(r.maNV + " — " + r.hoTen) + "</b>" +
            '<button type="button" class="btn btn-sm btn-outline-danger py-0 px-2" onclick="removeGtRow(' + idx + ')">×</button>' +
          "</div>" +
          '<div class="row g-2">' +
            '<div class="col-4"><label class="small text-muted">MSNV</label><input type="text" class="form-control form-control-sm" value="' + AppUtils.escHtml(r.maNV) + '" oninput="updateGtRow(' + idx + ',\'maNV\',this.value)"></div>' +
            '<div class="col-8"><label class="small text-muted">Họ tên</label><input type="text" class="form-control form-control-sm" value="' + AppUtils.escHtml(r.hoTen) + '" oninput="updateGtRow(' + idx + ',\'hoTen\',this.value)"></div>' +
            '<div class="col-6"><label class="small text-muted">Vị trí</label><input type="text" class="form-control form-control-sm" value="' + AppUtils.escHtml(r.viTri) + '" oninput="updateGtRow(' + idx + ',\'viTri\',this.value)"></div>' +
            '<div class="col-3"><label class="small text-muted">Thường</label><input type="number" step="0.5" class="form-control form-control-sm" value="' + r.gioThuong + '" oninput="updateGtRow(' + idx + ',\'gioThuong\',this.value)"></div>' +
            '<div class="col-3"><label class="small text-muted">CN/Lễ</label><input type="number" step="0.5" class="form-control form-control-sm" value="' + r.gioCN + '" oninput="updateGtRow(' + idx + ',\'gioCN\',this.value)"></div>' +
            '<div class="col-12"><label class="small text-muted">Lý do tăng ca</label><input type="text" class="form-control form-control-sm" value="' + AppUtils.escHtml(r.lyDo) + '" oninput="updateGtRow(' + idx + ',\'lyDo\',this.value)"></div>' +
          "</div>" +
        "</div>"
      );
    }).join("");
  }

  window.addGiaiTrinhRow = function () {
    state.gtRows.push({ maNV: "", hoTen: "", viTri: "Công nhân", lyDo: "Đáp ứng tiến độ sản xuất", gioThuong: 0, gioCN: 0, tongGio: 0 });
    renderGtRows();
  };

  window.removeGtRow = function (idx) {
    state.gtRows.splice(idx, 1);
    renderGtRows();
  };

  window.updateGtRow = function (idx, field, val) {
    var r = state.gtRows[idx];
    if (!r) return;
    r[field] = (field === "gioThuong" || field === "gioCN") ? (parseFloat(val) || 0) : val;
    r.tongGio = AppUtils.round2((parseFloat(r.gioThuong) || 0) + (parseFloat(r.gioCN) || 0));
  };

  window.inDonGiaiTrinh = function () {
    if (!state.gtRows.length) {
      showToast("Chưa có danh sách nhân sự để in đơn giải trình!", true);
      return;
    }
    var month = document.getElementById("gt-thang").value || AppUtils.currentMonthKey();
    var p = month.split("-");
    document.getElementById("pr-gt-header-date").textContent = document.getElementById("gt-ngay-header").value;
    document.getElementById("pr-gt-subtitle").textContent = "V/v: Công nhân có số giờ tăng ca trên 40 giờ trong tháng " + p[1] + "/" + p[0];
    var nd = document.getElementById("gt-noidung-them").value.trim();
    document.getElementById("pr-gt-noidung").innerHTML = nd
      ? AppUtils.escHtml(nd)
      : "<i>(lý do bố trí công nhân tăng ca + đính kèm danh sách công việc nếu có)</i>";

    document.getElementById("pr-gt-sign1").textContent = document.getElementById("gt-sign-1").value;
    document.getElementById("pr-gt-sign2").textContent = document.getElementById("gt-sign-2").value;
    document.getElementById("pr-gt-sign3").textContent = document.getElementById("gt-sign-3").value;
    document.getElementById("pr-gt-sign4").textContent = document.getElementById("gt-sign-4").value;

    document.getElementById("pr-gt-tbody").innerHTML = state.gtRows.map(function (r, idx) {
      var tong = AppUtils.round2((parseFloat(r.gioThuong) || 0) + (parseFloat(r.gioCN) || 0));
      return (
        "<tr>" +
          "<td>" + (idx + 1) + "</td>" +
          "<td>" + AppUtils.escHtml(r.maNV) + "</td>" +
          '<td style="text-align:left;">' + AppUtils.escHtml(r.hoTen) + "</td>" +
          '<td style="text-align:left;">' + AppUtils.escHtml(r.viTri) + "</td>" +
          '<td style="text-align:left;">' + AppUtils.escHtml(r.lyDo) + "</td>" +
          "<td>" + AppUtils.formatHours(r.gioThuong) + "</td>" +
          "<td>" + AppUtils.formatHours(r.gioCN) + "</td>" +
          "<td><b>" + AppUtils.formatHours(tong) + "</b></td>" +
        "</tr>"
      );
    }).join("");

    triggerPrint("print-area-giaitrinh", "portrait");
  };

  // --- MẪU 4: BẢNG YÊU CẦU & CHẤM CÔNG NGOÀI GIỜ (15 CỘT) ---
  window.xemThuPhieuAdmin = function () {
    var ngay = document.getElementById("adm-phieu-ngay").value || AppUtils.todayIso();
    var mode = isManager() ? document.getElementById("adm-phieu-chedo").value : "single";
    var btn = document.getElementById("btn-xuat-phieu-admin");
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin me-2"></i> Đang kéo danh sách...';

    AppApi.call("getDailyOTForm", ngay, mode, state.session.maNV, state.scope)
      .then(function (data) {
        state.adminOTRows = data.rows || [];
        renderAdminOTPreview();
        document.getElementById("preview-admin-container").classList.remove("d-none");
      })
      .catch(function (err) {
        showToast("Lỗi kéo bảng 15 cột: " + err.message, true);
      })
      .finally(function () {
        btn.disabled = false;
        btn.innerHTML = '<i class="fas fa-magnifying-glass me-2"></i> Kéo danh sách tăng ca theo ngày';
      });
  };

  function renderAdminOTPreview() {
    var box = document.getElementById("preview-admin-list");
    document.getElementById("adm-preview-count").textContent = state.adminOTRows.length;
    var total = state.adminOTRows.reduce(function (s, r) { return s + (parseFloat(r.totalHours) || 0); }, 0);
    document.getElementById("adm-preview-total").textContent = AppUtils.formatHours(total);

    if (!state.adminOTRows.length) {
      box.innerHTML = '<div class="text-center text-muted small py-3">Chưa có công nhân nào đăng ký tăng ca ngày này.</div>';
      return;
    }

    box.innerHTML = state.adminOTRows.map(function (r, idx) {
      return (
        '<div class="item-edit-card">' +
          '<div class="d-flex justify-content-between align-items-center mb-2">' +
            '<b class="small">' + (idx + 1) + ". " + AppUtils.escHtml(r.maNV + " — " + r.hoTen) + "</b>" +
            '<button type="button" class="btn btn-sm btn-outline-danger py-0 px-2" onclick="removeAdminOTRow(' + idx + ')">×</button>' +
          "</div>" +
          '<div class="row g-2">' +
            '<div class="col-4"><label class="small text-muted">Thực tế Từ</label><input type="time" class="form-control form-control-sm" value="' + AppUtils.escHtml(r.actFrom) + '" onchange="updateAdminOTRow(' + idx + ',\'actFrom\',this.value)"></div>' +
            '<div class="col-4"><label class="small text-muted">Thực tế Đến</label><input type="time" class="form-control form-control-sm" value="' + AppUtils.escHtml(r.actTo) + '" onchange="updateAdminOTRow(' + idx + ',\'actTo\',this.value)"></div>' +
            '<div class="col-4"><label class="small text-muted">Tổng giờ</label><input type="number" step="0.5" class="form-control form-control-sm fw-bold text-danger" value="' + r.totalHours + '" oninput="updateAdminOTRow(' + idx + ',\'totalHours\',this.value)"></div>' +
            '<div class="col-6"><label class="small text-muted">Project</label><input type="text" class="form-control form-control-sm" value="' + AppUtils.escHtml(r.project) + '" oninput="updateAdminOTRow(' + idx + ',\'project\',this.value)"></div>' +
            '<div class="col-6 d-flex align-items-end"><div class="form-check mb-1"><input class="form-check-input" type="checkbox" ' + (r.nightShift ? "checked" : "") + ' onchange="updateAdminOTRow(' + idx + ',\'nightShift\',this.checked)"><label class="form-check-label small fw-semibold">Ca đêm</label></div></div>' +
            '<div class="col-12"><label class="small text-muted">Lý do tăng ca</label><input type="text" class="form-control form-control-sm" value="' + AppUtils.escHtml(r.reason) + '" oninput="updateAdminOTRow(' + idx + ',\'reason\',this.value)"></div>' +
          "</div>" +
        "</div>"
      );
    }).join("");
  }

  window.removeAdminOTRow = function (idx) {
    state.adminOTRows.splice(idx, 1);
    renderAdminOTPreview();
  };

  window.updateAdminOTRow = function (idx, field, val) {
    var r = state.adminOTRows[idx];
    if (!r) return;
    if (field === "totalHours") {
      r.totalHours = parseFloat(val) || 0;
    } else if (field === "nightShift") {
      r.nightShift = Boolean(val);
    } else {
      r[field] = val;
      if (field === "actFrom" || field === "actTo") {
        r.totalHours = AppUtils.calcHours(r.actFrom, r.actTo, AppUtils.isSundayIso(r.ngayIso));
        renderAdminOTPreview();
        return;
      }
    }
    var total = state.adminOTRows.reduce(function (s, x) { return s + (parseFloat(x.totalHours) || 0); }, 0);
    document.getElementById("adm-preview-total").textContent = AppUtils.formatHours(total);
  };

  window.openExtraModalForAdmin = function () {
    document.getElementById("extra-date").value = document.getElementById("adm-phieu-ngay").value || AppUtils.todayIso();
    document.getElementById("extra-emp-wrap").classList.toggle("d-none", !isManager());
  };

  window.submitExtraOvertime = function () {
    var btn = document.getElementById("btn-submit-extra");
    var maNV = (isManager() && document.getElementById("extra-emp-select").value) || state.session.maNV;
    var ngay = document.getElementById("extra-date").value;
    var tuGio = document.getElementById("extra-start").value;
    var denGio = document.getElementById("extra-end").value;
    var noiDung = document.getElementById("extra-desc").value.trim();

    if (!ngay || !tuGio || !denGio || !noiDung) {
      showToast("Vui lòng nhập đầy đủ ngày, giờ và nội dung tăng ca!", true);
      return;
    }
    if (AppUtils.calcHours(tuGio, denGio, AppUtils.isSundayIso(ngay)) <= 0) {
      showToast("Giờ kết thúc phải khác giờ bắt đầu!", true);
      return;
    }

    btn.disabled = true;
    AppApi.call("submitOvertime", {
      scope: state.scope,
      maNV: maNV,
      ngay: ngay,
      ca: state.scope === "staff" ? "VP" : document.getElementById("extra-ca").value,
      tuGio: tuGio,
      denGio: denGio,
      noiDung: noiDung,
      nguoiGui: state.session.maNV
    })
      .then(function (res) {
        showToast((res && res.message) || "Đã bổ sung tăng ca!");
        document.getElementById("extra-desc").value = "";
        var modal = bootstrap.Modal.getInstance(document.getElementById("modalExtraOvertime"));
        if (modal) modal.hide();
        window.xemThuPhieuAdmin();
      })
      .catch(function (err) {
        showToast("Lỗi bổ sung: " + err.message, true);
      })
      .finally(function () {
        btn.disabled = false;
      });
  };

  window.inPhieuAdminThucTe = function () {
    if (!state.adminOTRows.length) {
      showToast("Không có danh sách tăng ca để in!", true);
      return;
    }
    var ngay = document.getElementById("adm-phieu-ngay").value || AppUtils.todayIso();
    document.getElementById("pr2-group").textContent = document.getElementById("adm-group").value;
    document.getElementById("pr2-section").textContent = document.getElementById("adm-section").value;
    document.getElementById("pr2-dept").textContent = document.getElementById("adm-dept").value;
    document.getElementById("pr2-sign-suggest").textContent = document.getElementById("adm-sign-suggest").value;
    document.getElementById("pr2-sign-check").textContent = document.getElementById("adm-sign-check").value;
    document.getElementById("pr2-sign-head").textContent = document.getElementById("adm-sign-head").value;
    document.getElementById("pr2-sign-bod").textContent = document.getElementById("adm-sign-bod").value;

    document.getElementById("pr2-tbody").innerHTML = state.adminOTRows.map(function (r, idx) {
      return (
        "<tr>" +
          "<td>" + (idx + 1) + "</td>" +
          "<td>" + AppUtils.escHtml(r.maNV) + "</td>" +
          '<td style="text-align:left;">' + AppUtils.escHtml(r.hoTen) + "</td>" +
          "<td>" + AppUtils.escHtml(r.project) + "</td>" +
          "<td>" + AppUtils.escHtml(r.costCenter) + "</td>" +
          "<td>" + AppUtils.escHtml(r.ngay) + "</td>" +
          "<td>" + AppUtils.escHtml(r.propFrom) + "</td>" +
          "<td>" + AppUtils.escHtml(r.propTo) + "</td>" +
          "<td>" + AppUtils.escHtml(r.actFrom) + "</td>" +
          "<td>" + AppUtils.escHtml(r.actTo) + "</td>" +
          "<td><b>" + AppUtils.formatHours(r.totalHours) + "</b></td>" +
          "<td>" + (r.nightShift ? "X" : "") + "</td>" +
          '<td style="text-align:left;">' + AppUtils.escHtml(r.reason) + "</td>" +
          "<td>" + AppUtils.escHtml(r.ngay) + "</td>" +
          "<td></td>" +
        "</tr>"
      );
    }).join("");

    AppApi.call("saveDailyOTAdjustments", ngay, state.adminOTRows, state.scope)
      .catch(function () {})
      .finally(function () {
        triggerPrint("print-area-admin", "landscape");
      });
  };

  initDefaults();
  loadInitialData();
})();
