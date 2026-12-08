(function () {
  "use strict";

  var form = document.getElementById("loginForm");
  var input = document.getElementById("maNV");
  var btn = document.getElementById("btnSubmit");
  var btnText = document.getElementById("btnText");
  var errorMsg = document.getElementById("error-msg");
  var modeBadge = document.getElementById("modeBadge");
  var deviceNoteText = document.getElementById("deviceNoteText");

  if (window.AppAuth && AppAuth.isDemoMode()) {
    if (modeBadge) modeBadge.textContent = "Chế độ Demo • 2 Khối";
    if (deviceNoteText) {
      deviceNoteText.innerHTML =
        "<strong>Tài khoản xem thử (Demo)</strong><br>" +
        "Admin: <code>601679</code> • Quản lý: <code>103476</code> • Tổ trưởng: <code>600022</code> • Công nhân: <code>600007</code> • Nhân viên VP: <code>600860</code>";
    }
  }

  function setLoading(active) {
    btn.disabled = active;
    btn.classList.toggle("loading", active);
    btn.setAttribute("aria-busy", String(active));
    btnText.textContent = active ? "Đang xác thực..." : "Đăng nhập";
  }

  function showError(message, invalidInput) {
    errorMsg.textContent = message;
    errorMsg.style.display = "block";
    if (invalidInput) {
      input.setAttribute("aria-invalid", "true");
      input.focus();
    }
  }

  input.addEventListener("input", function () {
    errorMsg.style.display = "none";
    input.removeAttribute("aria-invalid");
  });

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    if (btn.disabled) return;

    var maNV = input.value.trim();
    if (!maNV) {
      showError("Vui lòng nhập mã nhân viên để tiếp tục.", true);
      return;
    }
    if (!/^[0-9]+$/.test(maNV)) {
      showError("Mã nhân viên chỉ bao gồm chữ số.", true);
      return;
    }

    errorMsg.style.display = "none";
    input.removeAttribute("aria-invalid");
    setLoading(true);

    var isMobile = window.innerWidth <= 800 || /Android|webOS|iPhone|iPad|iPod|BlackBerry/i.test(navigator.userAgent);

    AppApi.call("loginUser", maNV)
      .then(function (res) {
        if (!res || !res.ok) {
          setLoading(false);
          showError((res && res.message) || "Mã nhân viên không tồn tại trong hệ thống!", true);
          return;
        }

        AppAuth.saveSession(res);
        btnText.textContent = "Đang chuyển trang...";

        var target = "mobile";
        if (!isMobile) {
          if (res.role === "admin") target = "admin";
          else if (res.role === "quanly") target = "pc";
        }
        AppAuth.goToPage(target);
      })
      .catch(function (err) {
        setLoading(false);
        showError((err && err.message) ? err.message : "Không thể kết nối máy chủ.", false);
      });
  });
})();
