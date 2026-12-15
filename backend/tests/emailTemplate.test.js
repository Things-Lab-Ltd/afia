const test = require("node:test");
const assert = require("node:assert/strict");
const { renderEmail } = require("../src/services/emailTemplate");
const { codeEmail } = require("../src/modules/auth/emailCode.service");
const { securityEmail, maskEmail } = require("../src/modules/auth/securityEmail");

test("email layout: escapes text, keeps links to http(s), and always has a plain-text copy", () => {
  const { html, text } = renderEmail({
    preheader: "p",
    heading: "<script>alert(1)</script>",
    paragraphs: ['Tom & "Jerry"'],
    button: { label: "Go", url: "javascript:alert(1)" },
    reason: "r",
    text: "plain",
  });
  assert.ok(!html.includes("<script>"));
  assert.ok(html.includes("&lt;script&gt;") && html.includes("Tom &amp; &quot;Jerry&quot;"));
  assert.ok(!html.includes("javascript:"));
  assert.equal(text, "plain");
});

test("code and security emails: designed version plus the plain text", () => {
  const code = codeEmail("SIGNUP", "482913");
  assert.match(code.html, /Welcome to Afia!/);
  assert.match(code.html, />482913</);
  assert.match(code.text, /482913[\s\S]*expires in 5 minutes/);

  const alert = securityEmail("emailChanged", { newEmail: "adaeze@gmail.com" });
  assert.equal(alert.subject, "The email on your Afia account was changed");
  assert.match(alert.html, /Security alert[\s\S]*ad\*\*\*@gmail\.com[\s\S]*Not you\? Secure your account/);
  assert.ok(!alert.html.includes("adaeze@"));
  assert.match(alert.text, /When: .*Nigeria time[\s\S]*Forgot password/);
  assert.deepEqual(["adaeze@gmail.com", "ab@x.ng", "a@x.ng"].map(maskEmail), ["ad***@gmail.com", "a***@x.ng", "***@x.ng"]);
});
