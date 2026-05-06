import re

with open("app.js", "r") as f:
    content = f.read()

# Replace privacy-modal toggle
search_privacy = r"""  function checkPrivacyConsent\(\) \{
    const modal   = document\.getElementById\('privacy-modal'\);
    const content = document\.getElementById\('app-content'\);
    if \(localStorage\.getItem\('sc_consent'\) === 'true'\) \{
      if \(modal\) modal\.style\.display = 'none';
      if \(content\) content\.style\.display = 'block';
    \} else \{
      if \(modal\) modal\.style\.display = 'flex';
      if \(content\) content\.style\.display = 'none';
    \}
  \}"""

replace_privacy = """  function checkPrivacyConsent() {
    const modal   = document.getElementById('privacy-modal');
    const content = document.getElementById('app-content');
    if (localStorage.getItem('sc_consent') === 'true') {
      if (modal) modal.close();
      if (content) content.style.display = 'block';
    } else {
      if (modal) modal.showModal();
      if (content) content.style.display = 'none';
    }
  }"""

content = re.sub(search_privacy, replace_privacy, content)

# Replace privacy-modal close
search_privacy_close = r"""  if \(btnEnter\) btnEnter\.addEventListener\('click', \(\) => \{
    localStorage\.setItem\('sc_consent', 'true'\);
    if \(privacyModal\) privacyModal\.style\.display = 'none';
    if \(appContent\)   appContent\.style\.display   = 'block';
  \}\);"""

replace_privacy_close = """  if (btnEnter) btnEnter.addEventListener('click', () => {
    localStorage.setItem('sc_consent', 'true');
    if (privacyModal) privacyModal.close();
    if (appContent)   appContent.style.display   = 'block';
  });"""

content = re.sub(search_privacy_close, replace_privacy_close, content)

# Replace emergency and export modal toggles
search_modals = r"""  // Emergencia
  if \(btnEmergency\)      btnEmergency\.addEventListener\('click', \(\) => \{ if \(emergencyModal\) emergencyModal\.style\.display = 'flex'; \}\);
  if \(btnCloseEmergency\) btnCloseEmergency\.addEventListener\('click', \(\) => \{ if \(emergencyModal\) emergencyModal\.style\.display = 'none'; \}\);
  if \(btnShowMapEmergency\) btnShowMapEmergency\.addEventListener\('click', \(\) => \{ if \(emergencyModal\) emergencyModal\.style\.display = 'none'; showNearbyHealthCenters\(\); \}\);
  if \(emergencyModal\)    emergencyModal\.addEventListener\('click', e => \{ if \(e\.target === emergencyModal\) emergencyModal\.style\.display = 'none'; \}\);

  // Exportar conversación
  if \(btnExport\)      btnExport\.addEventListener\('click', \(\) => \{ if \(exportModal\) \{ exportModal\.style\.display = 'flex'; if \(exportFeedback\) exportFeedback\.style\.display = 'none'; \} \}\);
  if \(btnCloseExport\) btnCloseExport\.addEventListener\('click', \(\) => \{ if \(exportModal\) exportModal\.style\.display = 'none'; \}\);
  if \(exportModal\)    exportModal\.addEventListener\('click', e => \{ if \(e\.target === exportModal\) exportModal\.style\.display = 'none'; \}\);"""

replace_modals = """  // Emergencia
  if (btnEmergency)      btnEmergency.addEventListener('click', () => { if (emergencyModal) emergencyModal.showModal(); });
  if (btnCloseEmergency) btnCloseEmergency.addEventListener('click', () => { if (emergencyModal) emergencyModal.close(); });
  if (btnShowMapEmergency) btnShowMapEmergency.addEventListener('click', () => { if (emergencyModal) emergencyModal.close(); showNearbyHealthCenters(); });
  if (emergencyModal)    emergencyModal.addEventListener('click', e => { if (e.target === emergencyModal) emergencyModal.close(); });

  // Exportar conversación
  if (btnExport)      btnExport.addEventListener('click', () => { if (exportModal) { exportModal.showModal(); if (exportFeedback) exportFeedback.style.display = 'none'; } });
  if (btnCloseExport) btnCloseExport.addEventListener('click', () => { if (exportModal) exportModal.close(); });
  if (exportModal)    exportModal.addEventListener('click', e => { if (e.target === exportModal) exportModal.close(); });"""

content = re.sub(search_modals, replace_modals, content)

with open("app.js", "w") as f:
    f.write(content)
