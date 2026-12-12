// Kingdom of Claude: the Password part of the settings panel (the gear). Off until a password is set; then every
// device that opens the page, this one included, must sign in. The server keeps only a salted hash (data/auth.json).
(() => {
  const set = document.getElementById("settings"); if (!set) return;
  const box = document.createElement("div"); box.id = "auth";
  box.innerHTML = `<h3>Password</h3><div class="row" id="auth-row"></div><div id="auth-form" hidden></div><div id="auth-note"></div>`;
  set.appendChild(box);
  const row = box.querySelector("#auth-row"), form = box.querySelector("#auth-form"), note = box.querySelector("#auth-note");
  let enabled = false, min = 8, canSet = true;   // canSet: the first password is set only on the computer that runs the server
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const post = (url, body) => fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  function show() {
    form.hidden = true; form.innerHTML = "";
    row.innerHTML = enabled
      ? `<button data-a="change" title="Choose a new password; every device signs in again">Change password</button><button data-a="remove" title="Open the page to everyone who can reach it again">Remove password</button><button data-a="out" title="Sign this device out">Sign out</button>`
      : canSet ? `<button data-a="set" title="Ask for a password before showing anything">Protect this page with a password</button>` : "";
    note.textContent = enabled ? "This page is protected: every device that opens it, this one included, must sign in."
      : canSet ? "A password protects the page on every device that opens it, including this one."
      : "Set the password on the computer that runs the server. It then protects the page on every device that opens it, including this one.";
  }
  function ask(kind) {
    const f = (id, label, ac) => `<label for="${id}">${esc(label)}</label><input type="password" id="${id}" autocomplete="${ac}" maxlength="200">`;
    form.innerHTML = (kind !== "set" ? f("auth-cur", "Current password", "current-password") : "")
      + (kind !== "remove" ? f("auth-new", kind === "set" ? "Password" : "New password", "new-password") + f("auth-again", "The same again", "new-password") : "")
      + `<div class="err" id="auth-err"></div><div class="row"><button data-a="cancel">Cancel</button><button data-a="go" class="on">${kind === "set" ? "Set password" : kind === "change" ? "Change password" : "Remove password"}</button></div>`;
    form.hidden = false; form.dataset.kind = kind; form.querySelector("input").focus();
  }
  async function go() {
    const kind = form.dataset.kind, val = (id) => (form.querySelector("#" + id) || {}).value || "", err = form.querySelector("#auth-err");
    const body = kind === "remove" ? { current: val("auth-cur"), remove: true } : { current: val("auth-cur"), new: val("auth-new") };
    if (kind !== "remove") {
      if (val("auth-new").length < min) { err.textContent = `Use at least ${min} characters.`; return; }
      if (val("auth-new") !== val("auth-again")) { err.textContent = "The two do not match."; return; }
    }
    if (kind === "set") delete body.current;
    try {
      const r = await post("auth/password", body);
      if (r.ok) { enabled = !!(await r.json()).enabled; show(); return; }
      err.textContent = r.status === 403 && kind === "set" ? "Set the password on the computer that runs the server." : r.status === 403 ? "That is not the current password." : r.status === 429 ? "Too many wrong passwords. Wait a minute, then try again."
        : r.status === 401 ? "You are signed out. Reload the page and sign in." : "Could not do that (" + r.status + ").";
    } catch (x) { err.textContent = "The village server did not answer. Is it running?"; }
  }
  box.addEventListener("click", async (e) => {
    const b = e.target.closest("button[data-a]"); if (!b) return;
    const a = b.dataset.a;
    if (a === "cancel") return show();
    if (a === "go") return go();
    if (a === "out") { try { await post("auth/logout", {}); } catch (x) { /* gone already */ } location.reload(); return; }
    ask(a);
  });
  // typing here is typing, not the map's keys; Enter sends, Escape cancels
  box.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.target.tagName === "INPUT") { if (e.key === "Enter") go(); else if (e.key === "Escape") show(); } });
  for (const ev of ["keyup", "keypress"]) box.addEventListener(ev, (e) => e.stopPropagation());
  show();
  // how things stand; and once a minute, whether this device is still signed in (if not: the sign-in page)
  async function look() {
    try {
      const r = await fetch("auth/status", { cache: "no-store" });
      if (r.status === 401) return location.reload();
      if (!r.ok) return;
      const s = await r.json(), was = enabled;
      const could = canSet;
      enabled = !!s.enabled; min = s.min || min; canSet = s.can_set !== false;
      if ((enabled !== was || canSet !== could) && form.hidden) show();
    } catch (x) { /* the server is away for a moment */ }
  }
  look(); setInterval(() => { if (!document.hidden) look(); }, 60e3);
})();
