/* global $, call, view */
// First run: screen access, control access, microphone, shortcut.
const PAGES = [
  { title: 'Screen access', text: 'To point at things, this app reads the titles and button names of your open windows. It turns on desktop accessibility while it runs and restores the old setting afterwards. Apps already open may need a restart.' },
  { title: 'Control access', text: '“Do it for me” lets the app act for you. It asks first before anything that sends, pays or deletes, and there is always a Stop button. Your desktop may show its own permission window the first time.' },
  { title: 'Microphone (optional)', text: 'Speak instead of typing. The microphone is on only while the mic button is pressed in. You can skip this.', button: 'Test the microphone',
    async action() {
      try { (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach((t) => t.stop()); return 'The microphone works.'; }
      catch { return 'I could not open the microphone. You can still type.'; }
    } },
  { title: 'Shortcut', async text() {
    const i = await call('window.info');
    return i.registered ? `Press ${i.shortcut.replace('Control', 'Ctrl')} to open or minimise the panel. You can change it in Settings.`
      : 'The keyboard shortcut could not be registered. Open the panel from the tray or taskbar.';
  } },
];
let page = 0;
async function showPage() {
  const p = PAGES[page];
  view('setup');
  $('setupcount').textContent = `Setup ${page + 1} of ${PAGES.length}`;
  $('setuptitle').textContent = p.title;
  $('setuptext').textContent = typeof p.text === 'function' ? await p.text() : p.text;
  $('setuptry').hidden = !p.button;
  $('setuptry').textContent = p.button || '';
  $('setupresult').textContent = '';
  $('setupprev').disabled = page === 0;
  $('setupnext').textContent = page === PAGES.length - 1 ? 'Finish' : 'Continue';
  $('setuptitle').focus();
}
function finish() {
  localStorage.setItem('onboarded', '1');
  view('settings');
}
$('setuptry').onclick = async () => { $('setupresult').textContent = await PAGES[page].action(); };
$('setupprev').onclick = () => { page--; showPage(); };
$('setupnext').onclick = () => { if (page === PAGES.length - 1) return finish(); page++; showPage(); };
$('setupskip').onclick = finish;
$('setupagain').onclick = () => { page = 0; showPage(); };
if (!localStorage.getItem('onboarded')) showPage();
