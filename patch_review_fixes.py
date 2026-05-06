import re

with open("app.js", "r") as f:
    content = f.read()

# Fix 1: Backwards compatibility for hashPin
# We will create a legacy hash function and fallback to it during login.

legacy_hash_code = """
  function hashPinLegacy(pin) {
    let h = 0;
    for (let i = 0; i < pin.length; i++) {
      h = (Math.imul(31, h) + pin.charCodeAt(i)) | 0;
    }
    return h.toString(36);
  }
"""

content = content.replace("  async function hashPin(pin) {", legacy_hash_code + "\n  async function hashPin(pin) {")

login_search = r"""    const pinHashed = await hashPin\(pin\);
    const userId = Object\.keys\(users\)\.find\(id => users\[id\]\.pinHash === pinHashed\);"""

login_replace = """    const pinHashed = await hashPin(pin);
    const legacyHash = hashPinLegacy(pin);
    let userId = Object.keys(users).find(id => users[id].pinHash === pinHashed);

    // Migrate legacy hash to new hash
    if (!userId) {
      userId = Object.keys(users).find(id => users[id].pinHash === legacyHash);
      if (userId) {
         users[userId].pinHash = pinHashed;
         saveUsers(users);
      }
    }"""

content = re.sub(login_search, login_replace, content)

# Fix 2: checkPrivacyConsent calling close() on unopened dialog
search_privacy_check = r"""  function checkPrivacyConsent\(\) \{
    const modal   = document\.getElementById\('privacy-modal'\);
    const content = document\.getElementById\('app-content'\);
    if \(localStorage\.getItem\('sc_consent'\) === 'true'\) \{
      if \(modal\) modal\.close\(\);
      if \(content\) content\.style\.display = 'block';
    \} else \{
      if \(modal\) modal\.showModal\(\);
      if \(content\) content\.style\.display = 'none';
    \}
  \}"""

replace_privacy_check = """  function checkPrivacyConsent() {
    const modal   = document.getElementById('privacy-modal');
    const content = document.getElementById('app-content');
    if (localStorage.getItem('sc_consent') === 'true') {
      if (modal && modal.open) modal.close();
      if (content) content.style.display = 'block';
    } else {
      if (modal && !modal.open) modal.showModal();
      if (content) content.style.display = 'none';
    }
  }"""

content = re.sub(search_privacy_check, replace_privacy_check, content)


with open("app.js", "w") as f:
    f.write(content)
