(function () {
  "use strict";

  var session = AppAuth.requireSuperAdminSession();
  if (!session) return;

  var TAB_TITLES = {
    users: "Quản lý Tài khoản & Phân quyền",
    workers: "Danh sách Công nhân trên BC CONG NHAN",
    attendance: "Sửa / Xóa Dữ liệu Công & Tăng ca",
    system: "Hệ thống & Bảo trì"
  };

  var state = {
    scope: "worker",
    users: [],
    workers: [],
    entries: [],
    month: ""
  };

  var toastTimer = null;

  function toast(msg) {
    var el = document.getElementById("toast");
    if (!el) return;
    el.textContent = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.textContent = ""; }, 3600);
  }

  function showError(msg) {
    var el = document.getElementById("error-notice");
    if (!el) return;
    el.hidden = !msg;
    el.textContent = msg || "";
  }

  function initUI() {
    var cfg = AppAuth.getConfig();
    if (cfg.SHEETS) {
      document.getElementById("adm-link-user").href = cfg.SHEETS.USER_URL;
      document.getElementById("adm-link-worker").href = cfg.SHEETS.WORKER_URL;
      document.getElementById("adm-link-staff").href = cfg.SHEETS.STAFF_URL;
      document.getElementById("adm-link-ot").href = cfg.SHEETS.OT_LOG_URL;
    }

    document.getElementById("adm-name").textContent = session.hoTen || "Quản trị viên";
    document.getElementById("adm-id").textContent = "MSNV: " + session.maNV + " • Admin";
    document.getElementById("adm-avatar").textContent = AppUtils.initials(session.hoTen || "AD");
    if (AppAuth.isDemoMode()) document.getElementById("demo-notice").hidden = false;

    if (localStorage.getItem("dd_pc_theme") === "dark") {
      document.body.classList.add("dark");
    }

    // Event delegation for dynamic table action buttons (prevents XSS via inline onclick)
    var usersTbody = document.getElementById("users-tbody");
    if (usersTbody) {
      usersTbody.addEventListener("click", function (ev) {
        var btn = ev.target.closest("button[data-action]");
        if (!btn) return;
        var act = btn.getAttribute("data-action");
        var code = btn.getAttribute("data-code") || "";
        var name = btn.getAttribute("data-name") || "";
        if (act === "edit-user") window.openUserModal(code);
        else if (act === "delete-user") window.deleteUserAccount(code, name);
      });
    }
    var workersTbody = document.getElementById("workers-tbody");
    if (workersTbody) {
      workersTbody.addEventListener("click", function (ev) {
        var btn = ev.target.closest("button[data-action='remove-bc']");
        if (!btn) return;
        window.removeWorkerFromBC(btn.getAttribute("data-code") || "", btn.getAttribute("data-name") || "");
      });
    }
    var attTbody = document.getElementById("att-tbody");
    if (attTbody) {
      attTbody.addEventListener("click", function (ev) {
        var btn = ev.target.closest("button[data-action]");
        if (!btn) return;
        var act = btn.getAttribute("data-action");
        var code = btn.getAttribute("data-code") || "";
        var date = btn.getAttribute("data-date") || "";
        if (act === "edit-att") window.openAttendanceModal(code, date);
        else if (act === "delete-att") window.deleteAttendanceEntry(code, date);
      });
    }
  }

  window.toggleMenu = function (force) {
    document.body.classList.toggle("menuopen", force === undefined ? !document.body.classList.contains("menuopen") : Boolean(force));
  };

  window.toggleTheme = function () {
    document.body.classList.toggle("dark");
    localStorage.setItem("dd_pc_theme", document.body.classList.contains("dark") ? "dark" : "light");
  };

  window.switchAdminTab = function (tab) {
    document.querySelectorAll(".view").forEach(function (v) { v.classList.remove("active"); });
    var target = document.getElementById("view-" + tab);
    if (target) target.classList.add("active");
    document.querySelectorAll(".nav button[data-tab]").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-tab") === tab);
    });
    document.getElementById("page-title").textContent = TAB_TITLES[tab] || "Quản trị";
    window.toggleMenu(false);
  };

  function applyConsoleData(data, meta) {
    if (!data) return;
    state.users = Array.isArray(data.users) ? data.users : [];
    state.workers = Array.isArray(data.workers) ? data.workers : [];
    state.entries = Array.isArray(data.entries) ? data.entries : [];
    if (data.month) {
      state.month = data.month;
      document.getElementById("att-month").value = data.month;
    }

    var c = data.counts || {};
    document.getElementById("st-total").textContent = c.total || state.users.length;
    document.getElementById("st-managers").textContent = (c.admin || 0) + (c.quanly || 0);
    document.getElementById("st-managers-sub").textContent = (c.admin || 0) + " Admin • " + (c.quanly || 0) + " Quản lý";
    document.getElementById("st-workers").textContent = (c.worker || 0) + (c.leader || 0);
    document.getElementById("st-workers-sub").textContent = (c.leader || 0) + " Tổ trưởng • " + (c.worker || 0) + " Công nhân";
    document.getElementById("st-office").textContent = c.office || 0;
    document.getElementById("adm-version-chip").textContent = "API " + (data.version || "v2.2") + " • Tháng " + (state.month || "");

    window.renderUsersTable();
    window.renderWorkersTable();
    window.renderAttendanceTable();

    var nowStr = new Date().toLocaleTimeString("vi-VN");
    document.getElementById("adm-last-sync").textContent =
      (meta && meta.fromCache) ? "Hiển thị từ cache (đang cập nhật ngầm…)" : ("Đồng bộ lúc " + nowStr);
  }

  window.onChangeAdminScope = function (sc) {
    state.scope = (sc === "staff") ? "staff" : "worker";
    window.loadConsoleData(false, "");
  };

  window.loadConsoleData = function (force, monthOverride) {
    var m = monthOverride !== undefined ? monthOverride : state.month;
    var btn = document.getElementById("btn-refresh-admin");
    if (btn) btn.disabled = true;
    showError("");

    AppApi.fetchSWR(
      "admin_console_" + state.scope + "_" + (m || "auto"),
      "adminGetConsoleData",
      [session.maNV, m || "", state.scope],
      applyConsoleData,
      { force: Boolean(force) }
    )
      .then(function () {
        if (force) toast("Đã đồng bộ dữ liệu quản trị mới nhất!");
      })
      .catch(function (err) {
        showError("Lỗi tải trang quản trị: " + err.message);
      })
      .finally(function () {
        if (btn) btn.disabled = false;
      });
  };

  // --------------------------------------------------------------------------
  // TAB 1: QUẢN LÝ USER (THÊM / SỬA / XÓA / ĐỔI ROLE)
  // --------------------------------------------------------------------------
  window.renderUsersTable = function () {
    var q = (document.getElementById("u-search").value || "").toLowerCase().trim();
    var rf = document.getElementById("u-role-filter").value;
    var list = state.users.filter(function (u) {
      if (rf && u.role !== rf) return false;
      if (q) {
        var hay = (u.maNV + " " + u.hoTen + " " + u.roleLabel + " " + (u.xuongPhong || "") + " " + (u.toNhom || "")).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    var tbody = document.getElementById("users-tbody");
    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="7" class="empty">Không tìm thấy tài khoản nào phù hợp.</td></tr>';
      return;
    }

    tbody.innerHTML = list.map(function (u, idx) {
      var isSelf = u.maNV === session.maNV;
      var syncBadge = "";
      if (u.role === "worker" || u.role === "leader") {
        if (u.inBC) syncBadge = '<span class="sync-tag ok">✓ Có trong BC Công nhân</span>';
        else if (u.inHR) syncBadge = '<span class="sync-tag warn">⚠ Chưa có trong BC</span>';
        else syncBadge = '<span class="sync-tag warn">⚠ Không thấy mã trong HR</span>';
      } else if (u.role === "office") {
        syncBadge = u.inStaffSheet
          ? '<span class="sync-tag ok">✓ Có trong Sheet Nhân viên</span>'
          : '<span class="sync-tag warn">⚠ Chưa có dòng TANG CA</span>';
      } else {
        syncBadge = u.inHR ? '<span class="sync-tag muted">✓ Khớp hồ sơ HR</span>' : '<span class="sync-tag muted">Tài khoản nội bộ</span>';
      }

      var hrText = [u.xuongPhong, u.toNhom, u.viTri].filter(Boolean).join(" • ") || "—";
      return (
        "<tr>" +
          "<td>" + (idx + 1) + "</td>" +
          "<td><b>" + AppUtils.escHtml(u.maNV) + "</b>" + (isSelf ? ' <span class="badge">Bạn</span>' : "") + "</td>" +
          '<td><div class="person"><span class="miniavatar">' + AppUtils.initials(u.hoTen) + "</span><b>" + AppUtils.escHtml(u.hoTen) + "</b></div></td>" +
          '<td><span class="role-pill ' + AppUtils.escHtml(u.role) + '">' + AppUtils.escHtml(u.roleLabel) + " (" + AppUtils.escHtml(u.rawRole) + ")</span></td>" +
          '<td class="wrap">' + AppUtils.escHtml(hrText) + "</td>" +
          "<td>" + syncBadge + "</td>" +
          '<td style="text-align:right">' +
            '<div class="actions" style="justify-content:flex-end;gap:6px;">' +
              '<button class="btn btn-sm" data-action="edit-user" data-code="' + AppUtils.escHtml(u.maNV) + '">✎ Sửa</button>' +
              (isSelf ? "" : '<button class="btn btn-sm btn-danger-outline" data-action="delete-user" data-code="' + AppUtils.escHtml(u.maNV) + '" data-name="' + AppUtils.escHtml(u.hoTen) + '">🗑 Xóa</button>') +
            "</div>" +
          "</td>" +
        "</tr>"
      );
    }).join("");
  };

  window.openUserModal = function (editCode) {
    var u = editCode ? state.users.find(function (x) { return x.maNV === editCode; }) : null;
    var isSelf = Boolean(u && u.maNV === session.maNV);
    document.getElementById("user-dialog-title").textContent = u ? ("Chỉnh sửa tài khoản " + u.maNV) : "Cấp tài khoản User mới";
    document.getElementById("u-old-code").value = u ? u.maNV : "";
    document.getElementById("u-code").value = u ? u.maNV : "";
    document.getElementById("u-name").value = u ? u.hoTen : "";
    var roleEl = document.getElementById("u-role");
    roleEl.value = u ? u.role : "worker";
    roleEl.disabled = isSelf;
    document.getElementById("u-hr-hint").textContent = u
      ? ((isSelf ? "Không thể tự hạ quyền tài khoản Admin đang đăng nhập. " : "") + "Thông tin HR hiện tại: " + ([u.xuongPhong, u.toNhom, u.viTri].filter(Boolean).join(" • ") || "Chưa có trong DU LIEU NHAN SU"))
      : 'Bấm "Tra từ HR" để tự động điền Họ tên từ DU LIEU NHAN SU.';
    document.getElementById("user-dialog").showModal();
  };

  window.lookupHrCode = function () {
    var code = document.getElementById("u-code").value.trim();
    if (!code) { toast("Hãy nhập Mã NV trước khi tra!"); return; }
    var btn = document.getElementById("btn-hr-lookup");
    btn.disabled = true;
    AppApi.call("adminLookupHrByCode", session.maNV, code)
      .then(function (hr) {
        if (!hr) {
          document.getElementById("u-hr-hint").textContent = "Không tìm thấy mã " + code + " trong DU LIEU NHAN SU — bạn vẫn có thể tự nhập tên.";
          return;
        }
        document.getElementById("u-name").value = hr.hoTen || "";
        document.getElementById("u-hr-hint").textContent =
          "✓ Khớp HR: " + [hr.hoTen, hr.xuongPhong, hr.toNhom, hr.viTri, hr.trangThai].filter(Boolean).join(" • ");
        if (String(hr.nhomLaoDong || "").toLowerCase().indexOf("văn phòng") !== -1) {
          document.getElementById("u-role").value = "office";
        }
      })
      .catch(function (err) { toast("Lỗi tra HR: " + err.message); })
      .finally(function () { btn.disabled = false; });
  };

  window.saveUserForm = function () {
    var oldCode = document.getElementById("u-old-code").value.trim();
    var code = document.getElementById("u-code").value.trim();
    var name = document.getElementById("u-name").value.trim();
    var role = document.getElementById("u-role").value;

    if (!code || !name) { toast("Vui lòng nhập đầy đủ Mã NV và Họ tên!"); return; }
    if (!/^[0-9]+$/.test(code)) { toast("Mã NV chỉ được bao gồm chữ số (để đăng nhập được)!"); return; }
    if (oldCode === session.maNV && role !== "admin") {
      toast("Không thể tự thay đổi quyền tài khoản Admin đang đăng nhập!");
      return;
    }

    var btn = document.getElementById("btn-save-user");
    btn.disabled = true;
    btn.textContent = "Đang lưu...";

    var action = oldCode ? "adminUpdateUser" : "adminCreateUser";
    var payload = oldCode ? { oldMaNV: oldCode, maNV: code, hoTen: name, role: role } : { maNV: code, hoTen: name, role: role };

    AppApi.call(action, session.maNV, payload)
      .then(function (res) {
        document.getElementById("user-dialog").close();
        toast((res && res.message) || "Đã lưu tài khoản!");
        window.loadConsoleData(true);
      })
      .catch(function (err) { toast("Lỗi: " + err.message); })
      .finally(function () {
        btn.disabled = false;
        btn.textContent = "Lưu tài khoản";
      });
  };

  window.deleteUserAccount = function (code, name) {
    if (!confirm("Xác nhận xóa tài khoản " + code + " (" + name + ") khỏi Sheet User?\nNgười này sẽ không thể đăng nhập được nữa.")) return;
    AppApi.call("adminDeleteUser", session.maNV, code)
      .then(function (res) {
        toast((res && res.message) || "Đã xóa tài khoản!");
        window.loadConsoleData(true);
      })
      .catch(function (err) { toast("Lỗi xóa: " + err.message); });
  };

  window.exportUsersCsv = function () {
    AppUtils.downloadCsv(
      "danh-sach-tai-khoan-" + AppUtils.todayIso() + ".csv",
      ["Mã NV", "Họ và tên", "Role (Sheet)", "Tên quyền", "Xưởng/Phòng", "Tổ nhóm", "Vị trí", "Có trong BC"],
      state.users.map(function (u) {
        return [u.maNV, u.hoTen, u.rawRole, u.roleLabel, u.xuongPhong, u.toNhom, u.viTri, u.inBC ? "Có" : "Chưa"];
      })
    );
    toast("Đã xuất CSV danh sách tài khoản!");
  };

  // --------------------------------------------------------------------------
  // TAB 2: DANH SÁCH BC CONG NHAN
  // --------------------------------------------------------------------------
  window.renderWorkersTable = function () {
    var q = (document.getElementById("bc-search").value || "").toLowerCase().trim();
    var list = state.workers.filter(function (w) {
      if (!q) return true;
      return (w.maNV + " " + w.hoTen + " " + w.xuongPhong + " " + w.toNhom + " " + w.viTri).toLowerCase().indexOf(q) !== -1;
    });

    var tbody = document.getElementById("workers-tbody");
    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="8" class="empty">Không có công nhân phù hợp.</td></tr>';
      return;
    }

    tbody.innerHTML = list.map(function (w, idx) {
      var isOff = String(w.trangThai || "").toLowerCase().indexOf("nghỉ") !== -1;
      return (
        "<tr>" +
          "<td>" + (idx + 1) + "</td>" +
          "<td><b>" + AppUtils.escHtml(w.maNV) + "</b></td>" +
          "<td><b>" + AppUtils.escHtml(w.hoTen) + "</b></td>" +
          "<td>" + AppUtils.escHtml(w.xuongPhong) + "</td>" +
          "<td>" + AppUtils.escHtml(w.toNhom) + "</td>" +
          "<td>" + AppUtils.escHtml(w.viTri) + "</td>" +
          '<td><span class="badge ' + (isOff ? "off" : "") + '">' + AppUtils.escHtml(w.trangThai || "Đang làm việc") + "</span></td>" +
          '<td style="text-align:right"><button class="btn btn-sm btn-danger-outline" data-action="remove-bc" data-code="' + AppUtils.escHtml(w.maNV) + '" data-name="' + AppUtils.escHtml(w.hoTen) + '">Gỡ khỏi BC</button></td>' +
        "</tr>"
      );
    }).join("");
  };

  window.addWorkerToBC = function () {
    var code = document.getElementById("bc-add-code").value.trim();
    if (!code) { toast("Vui lòng nhập Mã NV cần thêm!"); return; }
    if (!/^[0-9]+$/.test(code)) { toast("Mã NV chỉ bao gồm chữ số!"); return; }
    var btn = document.getElementById("btn-bc-add");
    btn.disabled = true;
    AppApi.call("adminAddWorkerToBC", session.maNV, code)
      .then(function (res) {
        document.getElementById("bc-add-code").value = "";
        toast((res && res.message) || "Đã thêm vào BC CONG NHAN!");
        window.loadConsoleData(true);
      })
      .catch(function (err) { toast("Lỗi: " + err.message); })
      .finally(function () { btn.disabled = false; });
  };

  window.removeWorkerFromBC = function (code, name) {
    if (!confirm("Gỡ công nhân " + code + " (" + name + ") khỏi danh sách BC CONG NHAN?\n(Công thức của bảng sẽ được giữ nguyên.)")) return;
    AppApi.call("adminRemoveWorkerFromBC", session.maNV, code)
      .then(function (res) {
        toast((res && res.message) || "Đã gỡ khỏi BC CONG NHAN!");
        window.loadConsoleData(true);
      })
      .catch(function (err) { toast("Lỗi: " + err.message); });
  };

  // --------------------------------------------------------------------------
  // TAB 3: SỬA / XÓA DỮ LIỆU CÔNG & TĂNG CA
  // --------------------------------------------------------------------------
  window.renderAttendanceTable = function () {
    var q = (document.getElementById("att-search").value || "").toLowerCase().trim();
    var df = document.getElementById("att-date-filter").value;
    var list = state.entries.filter(function (e) {
      if (df && e.ngayIso !== df) return false;
      if (q) {
        var hay = (e.maNV + " " + e.hoTen + " " + e.ghiChu + " " + e.handkey + " " + e.ca).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    var tbody = document.getElementById("att-tbody");
    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="9" class="empty">Chưa có dữ liệu ngày công phù hợp trong tháng này.</td></tr>';
      return;
    }

    var rowsHtml = list.slice(0, 300).map(function (e) {
      var noteParts = [];
      if (e.ghiChu) noteParts.push(e.ghiChu);
      if (e.handkey) noteParts.push("Vân tay: " + e.handkey);
      return (
        "<tr>" +
          "<td><b>" + AppUtils.escHtml(e.ngayDisplay) + '</b><div class="sub">' + AppUtils.escHtml(e.thu) + "</div></td>" +
          "<td><b>" + AppUtils.escHtml(e.maNV) + "</b></td>" +
          "<td>" + AppUtils.escHtml(e.hoTen) + "</td>" +
          "<td>" + AppUtils.escHtml(e.ca) + "</td>" +
          '<td style="text-align:center">' + (e.gioHC > 0 ? '<span class="pill-hc">' + AppUtils.formatHours(e.gioHC) + "h</span>" : "–") + "</td>" +
          '<td style="text-align:center">' + (e.gioTC > 0 ? '<span class="pill-tc">+' + AppUtils.formatHours(e.gioTC) + "h</span>" : "–") + "</td>" +
          '<td style="text-align:center">' + (e.leaveCode ? '<span class="pill-leave">' + AppUtils.escHtml(e.leaveCode) + "</span>" : "–") + "</td>" +
          '<td class="wrap">' + AppUtils.escHtml(noteParts.join(" | ") || "—") + "</td>" +
          '<td style="text-align:right">' +
            '<div class="actions" style="justify-content:flex-end;gap:6px;">' +
              '<button class="btn btn-sm" data-action="edit-att" data-code="' + AppUtils.escHtml(e.maNV) + '" data-date="' + AppUtils.escHtml(e.ngayIso) + '">✎ Sửa</button>' +
              '<button class="btn btn-sm btn-danger-outline" data-action="delete-att" data-code="' + AppUtils.escHtml(e.maNV) + '" data-date="' + AppUtils.escHtml(e.ngayIso) + '">🗑 Xóa</button>' +
            "</div>" +
          "</td>" +
        "</tr>"
      );
    }).join("");
    if (list.length > 300) {
      rowsHtml += '<tr><td colspan="9" class="empty">Đang hiển thị 300 / ' + list.length + ' bản ghi. Hãy dùng bộ lọc ngày hoặc tìm kiếm để thu hẹp kết quả.</td></tr>';
    }
    tbody.innerHTML = rowsHtml;
  };

  window.openAttendanceModal = function (code, ngayIso) {
    var ex = (code && ngayIso)
      ? state.entries.find(function (e) { return e.maNV === code && e.ngayIso === ngayIso; })
      : null;

    document.getElementById("att-dialog-title").textContent = ex
      ? ("Sửa ngày công " + ex.ngayDisplay + " — " + ex.maNV + " (" + ex.hoTen + ")")
      : "Nhập / Sửa dữ liệu 1 ngày công";
    document.getElementById("att-code").value = ex ? ex.maNV : "";
    document.getElementById("att-date").value = ex ? ex.ngayIso : AppUtils.todayIso();
    document.getElementById("att-ca").value = ex ? (ex.ca || (state.scope === "staff" ? "VP" : "CA1")) : (state.scope === "staff" ? "VP" : "CA1");
    document.getElementById("att-leave").value = ex ? (ex.leaveCode || "") : "";
    document.getElementById("att-hc").value = ex ? ex.gioHC : (state.scope === "staff" ? 0 : 8);
    document.getElementById("att-tc").value = ex ? ex.gioTC : 0;
    document.getElementById("att-duan").value = ex ? (ex.duAn || "") : "";
    document.getElementById("att-note").value = ex ? (ex.ghiChu || "") : "";
    document.getElementById("att-dialog").showModal();
  };

  window.saveAttendanceForm = function () {
    var code = document.getElementById("att-code").value.trim();
    var ngay = document.getElementById("att-date").value;
    var gioHC = parseFloat(document.getElementById("att-hc").value);
    var gioTC = parseFloat(document.getElementById("att-tc").value);
    if (!code || !ngay) { toast("Vui lòng nhập Mã NV và Ngày!"); return; }
    if (!/^[0-9]+$/.test(code)) { toast("Mã NV chỉ bao gồm chữ số!"); return; }
    if (!Number.isFinite(gioHC)) gioHC = 0;
    if (!Number.isFinite(gioTC)) gioTC = 0;
    if (gioHC < 0 || gioHC > 24 || gioTC < 0 || gioTC > 24) {
      toast("Số giờ HC và TC phải nằm trong khoảng 0 – 24 giờ!");
      return;
    }

    var btn = document.getElementById("btn-save-att");
    btn.disabled = true;
    btn.textContent = "Đang lưu...";

    AppApi.call("adminUpdateAttendanceRow", session.maNV, {
      scope: state.scope,
      maNV: code,
      ngay: ngay,
      ca: document.getElementById("att-ca").value,
      leaveCode: document.getElementById("att-leave").value,
      gioHC: gioHC,
      gioTC: gioTC,
      duAn: document.getElementById("att-duan").value.trim(),
      ghiChu: document.getElementById("att-note").value.trim()
    })
      .then(function (res) {
        document.getElementById("att-dialog").close();
        toast((res && res.message) || "Đã lưu ngày công!");
        window.loadConsoleData(true, ngay.substring(0, 7));
      })
      .catch(function (err) { toast("Lỗi: " + err.message); })
      .finally(function () {
        btn.disabled = false;
        btn.textContent = "Lưu thay đổi";
      });
  };

  window.deleteAttendanceEntry = function (code, ngayIso) {
    if (!confirm("Xóa sạch giờ công & tăng ca ngày " + AppUtils.formatDisplayDate(ngayIso) + " của mã " + code + "?\n(Chỉ xóa dữ liệu nhập, giữ nguyên công thức Sheet.)")) return;
    AppApi.call("adminDeleteAttendanceRow", session.maNV, code, ngayIso, state.scope)
      .then(function (res) {
        toast((res && res.message) || "Đã xóa dữ liệu ngày công!");
        window.loadConsoleData(true);
      })
      .catch(function (err) { toast("Lỗi xóa: " + err.message); });
  };

  // --------------------------------------------------------------------------
  // TAB 4: BẢO TRÌ HỆ THỐNG
  // --------------------------------------------------------------------------
  window.purgeAllCaches = function () {
    AppApi.invalidateCache();
    AppApi.call("clearServerCache")
      .then(function () {
        toast("Đã xóa sạch Cache Server và Cache trình duyệt!");
        window.loadConsoleData(true);
      })
      .catch(function (err) { toast("Lỗi xóa cache: " + err.message); });
  };

  window.runPingCheck = function () {
    var el = document.getElementById("sys-ping-info");
    el.textContent = "Đang gọi ping...";
    var t0 = Date.now();
    AppApi.call("ping")
      .then(function (res) {
        var ms = Date.now() - t0;
        el.textContent = "✓ Kết nối OK (" + ms + " ms) — " + (res.service || "API") + " • Phiên bản: " + (res.version || "?");
      })
      .catch(function (err) {
        el.textContent = "✗ Lỗi kết nối: " + err.message;
      });
  };

  // --------------------------------------------------------------------------
  // CHUYỂN THÁNG MỚI AN TOÀN 100% CÔNG THỨC
  // --------------------------------------------------------------------------
  function suggestNextMonth(baseMonthStr) {
    var m = String(baseMonthStr || AppUtils.currentMonthKey()).match(/^(\d{4})-(\d{2})$/);
    if (!m) return AppUtils.currentMonthKey();
    var y = parseInt(m[1], 10);
    var mo = parseInt(m[2], 10) + 1;
    if (mo > 12) { mo = 1; y += 1; }
    return y + "-" + AppUtils.pad2(mo);
  }

  window.openRolloverModal = function () {
    var nextM = suggestNextMonth(state.month);
    document.getElementById("rollover-month").value = nextM;
    document.getElementById("rollover-worker").checked = true;
    document.getElementById("rollover-staff").checked = true;
    document.getElementById("rollover-vantay").checked = false;
    document.getElementById("rollover-otlog").checked = false;
    document.getElementById("rollover-confirm").value = "";
    window.updateRolloverConfirmState();
    document.getElementById("rollover-dialog").showModal();
  };

  window.updateRolloverConfirmState = function () {
    var targetMonth = (document.getElementById("rollover-month").value || "").trim();
    var confirmVal = (document.getElementById("rollover-confirm").value || "").trim();
    var anyChecked =
      document.getElementById("rollover-worker").checked ||
      document.getElementById("rollover-staff").checked ||
      document.getElementById("rollover-vantay").checked ||
      document.getElementById("rollover-otlog").checked;

    var lbl = document.getElementById("rollover-confirm-target");
    if (lbl) lbl.textContent = targetMonth || "YYYY-MM";
    var btn = document.getElementById("btn-exec-rollover");
    if (btn) {
      btn.disabled = !(targetMonth && /^\d{4}-\d{2}$/.test(targetMonth) && confirmVal === targetMonth && anyChecked);
    }
  };

  window.executeMonthRollover = function () {
    var targetMonth = (document.getElementById("rollover-month").value || "").trim();
    var confirmVal = (document.getElementById("rollover-confirm").value || "").trim();
    if (!/^\d{4}-\d{2}$/.test(targetMonth) || confirmVal !== targetMonth) {
      toast("Vui lòng nhập đúng tháng đích (" + targetMonth + ") để xác nhận!");
      return;
    }

    var payload = {
      targetMonth: targetMonth,
      resetWorker: document.getElementById("rollover-worker").checked,
      resetStaff: document.getElementById("rollover-staff").checked,
      resetVanTay: document.getElementById("rollover-vantay").checked,
      resetOtLog: document.getElementById("rollover-otlog").checked
    };

    var btn = document.getElementById("btn-exec-rollover");
    btn.disabled = true;
    btn.textContent = "Đang chuyển tháng & giữ công thức...";

    AppApi.call("adminRolloverMonth", session.maNV, payload)
      .then(function (res) {
        document.getElementById("rollover-dialog").close();
        AppApi.invalidateCache();
        toast((res && res.message) || ("Đã chuyển sang tháng " + targetMonth + " thành công!"));
        state.month = targetMonth;
        var attMonthEl = document.getElementById("att-month");
        if (attMonthEl) attMonthEl.value = targetMonth;
        window.loadConsoleData(true, targetMonth);
      })
      .catch(function (err) {
        toast("Lỗi chuyển tháng: " + err.message);
      })
      .finally(function () {
        btn.textContent = "🗓 Xác nhận Chuyển tháng mới";
        window.updateRolloverConfirmState();
      });
  };

  initUI();
  window.loadConsoleData(false);
})();
