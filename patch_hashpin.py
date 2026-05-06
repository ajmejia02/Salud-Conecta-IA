import re

with open("app.js", "r") as f:
    content = f.read()

# Replace hashPin
hash_search = r"""  function hashPin\(pin\) \{
    // Hash simple para no guardar el PIN en texto plano
    let h = 0;
    for \(let i = 0; i < pin\.length; i\+\+\) \{
      h = \(Math\.imul\(31, h\) \+ pin\.charCodeAt\(i\)\) \| 0;
    \}
    return h\.toString\(36\);
  \}"""

hash_replace = """  async function hashPin(pin) {
    const encoder = new TextEncoder();
    const data = encoder.encode(pin);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  }"""

content = re.sub(hash_search, hash_replace, content)

# Replace login
login_search = r"""  window\.doLogin = function\(\) \{
    const pin = getPinValue\('login-p'\);
    if \(pin\.length !== 4\) \{
      showAuthError\('login-error', 'Ingresá los 4 dígitos de tu PIN\.'\);
      return;
    \}
    const users = getUsers\(\);
    const userId = Object\.keys\(users\)\.find\(id => users\[id\]\.pinHash === hashPin\(pin\)\);
    if \(!userId\) \{
      showAuthError\('login-error', 'PIN incorrecto\. Intentá de nuevo\.'\);
      shakePins\('login-p'\);
      return;
    \}"""

login_replace = """  window.doLogin = async function() {
    const pin = getPinValue('login-p');
    if (pin.length !== 4) {
      showAuthError('login-error', 'Ingresá los 4 dígitos de tu PIN.');
      return;
    }
    const users = getUsers();
    const pinHashed = await hashPin(pin);
    const userId = Object.keys(users).find(id => users[id].pinHash === pinHashed);
    if (!userId) {
      showAuthError('login-error', 'PIN incorrecto. Intentá de nuevo.');
      shakePins('login-p');
      return;
    }"""

content = re.sub(login_search, login_replace, content)

# Replace register
register_search = r"""  window\.doRegister = function\(\) \{
    const name = document\.getElementById\('reg-name'\)\?\.value\.trim\(\);
    const pin  = getPinValue\('reg-p'\);

    if \(!name\) \{
      showAuthError\('register-error', 'Escribí tu nombre para continuar\.'\);
      return;
    \}
    if \(pin\.length !== 4\) \{
      showAuthError\('register-error', 'Elegí un PIN de 4 dígitos\.'\);
      return;
    \}

    const userId  = 'user_' \+ Date\.now\(\);
    const users   = getUsers\(\);
    users\[userId\] = \{ pinHash: hashPin\(pin\), createdAt: new Date\(\)\.toISOString\(\) \};"""

register_replace = """  window.doRegister = async function() {
    const name = document.getElementById('reg-name')?.value.trim();
    const pin  = getPinValue('reg-p');

    if (!name) {
      showAuthError('register-error', 'Escribí tu nombre para continuar.');
      return;
    }
    if (pin.length !== 4) {
      showAuthError('register-error', 'Elegí un PIN de 4 dígitos.');
      return;
    }

    const userId  = 'user_' + Date.now();
    const users   = getUsers();
    const pinHashed = await hashPin(pin);
    users[userId] = { pinHash: pinHashed, createdAt: new Date().toISOString() };"""

content = re.sub(register_search, register_replace, content)

# Replace auto login
auto_login_search = r"""              // último dígito — intentar login automático si es el form de login
              if \(prefix === 'login-p'\) \{
                const pin = getPinValue\('login-p'\);
                if \(pin\.length === 4\) doLogin\(\);
              \}"""

auto_login_replace = """              // último dígito — intentar login automático si es el form de login
              if (prefix === 'login-p') {
                const pin = getPinValue('login-p');
                if (pin.length === 4) doLogin();
              }"""

content = re.sub(auto_login_search, auto_login_replace, content)


# Replace saveProfile
save_profile_search = r"""  function saveProfile\(\) \{
    if \(!appState\.currentUser\) return;

    const get    = id => document\.getElementById\(id\)\?\.value\?\.trim\(\) \|\| '';
    const getChk = id => document\.getElementById\(id\)\?\.checked \|\| false;

    const profile = \{
      name:            get\('pf-name'\),
      birthdate:       get\('pf-birthdate'\),
      sex:             get\('pf-sex'\),
      address:         get\('pf-address'\),
      phone:           get\('pf-phone'\),
      blood:           get\('pf-blood'\),
      weight:          get\('pf-weight'\),
      height:          get\('pf-height'\),
      pregnant:        get\('pf-pregnant'\),
      allergies:       get\('pf-allergies'\),
      meds:            get\('pf-meds'\),
      otherConditions: get\('pf-other'\),
      ecName:          get\('pf-ec-name'\),
      ecPhone:         get\('pf-ec-phone'\),
      diabetes:        getChk\('pf-diabetes'\),
      hypertension:    getChk\('pf-hypertension'\),
      asthma:          getChk\('pf-asthma'\),
      heart:           getChk\('pf-heart'\),
      kidney:          getChk\('pf-kidney'\),
      liver:           getChk\('pf-liver'\)
    \};

    // Cambiar PIN si llenó los 4 dígitos
    const newPin = \['pf-pin1','pf-pin2','pf-pin3','pf-pin4'\]
      \.map\(id => document\.getElementById\(id\)\?\.value \|\| ''\)\.join\(''\);
    if \(newPin\.length === 4\) \{
      const users = getUsers\(\);
      if \(users\[appState\.currentUser\]\) \{
        users\[appState\.currentUser\]\.pinHash = hashPin\(newPin\);"""

save_profile_replace = """  async function saveProfile() {
    if (!appState.currentUser) return;

    const get    = id => document.getElementById(id)?.value?.trim() || '';
    const getChk = id => document.getElementById(id)?.checked || false;

    const profile = {
      name:            get('pf-name'),
      birthdate:       get('pf-birthdate'),
      sex:             get('pf-sex'),
      address:         get('pf-address'),
      phone:           get('pf-phone'),
      blood:           get('pf-blood'),
      weight:          get('pf-weight'),
      height:          get('pf-height'),
      pregnant:        get('pf-pregnant'),
      allergies:       get('pf-allergies'),
      meds:            get('pf-meds'),
      otherConditions: get('pf-other'),
      ecName:          get('pf-ec-name'),
      ecPhone:         get('pf-ec-phone'),
      diabetes:        getChk('pf-diabetes'),
      hypertension:    getChk('pf-hypertension'),
      asthma:          getChk('pf-asthma'),
      heart:           getChk('pf-heart'),
      kidney:          getChk('pf-kidney'),
      liver:           getChk('pf-liver')
    };

    // Cambiar PIN si llenó los 4 dígitos
    const newPin = ['pf-pin1','pf-pin2','pf-pin3','pf-pin4']
      .map(id => document.getElementById(id)?.value || '').join('');
    if (newPin.length === 4) {
      const users = getUsers();
      if (users[appState.currentUser]) {
        users[appState.currentUser].pinHash = await hashPin(newPin);"""

content = re.sub(save_profile_search, save_profile_replace, content)


with open("app.js", "w") as f:
    f.write(content)
