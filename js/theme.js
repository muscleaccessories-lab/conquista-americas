// Aparência: automática (segue o aparelho), clara ou escura.
// O script do index.html já põe data-theme antes da primeira pintura; aqui ficam a troca e o acompanhamento.
const KEY = 'conquista.tema';
const BAR = { light: '#f6f6f3', dark: '#101418' };
const media = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
let pref = 'auto';
try { pref = localStorage.getItem(KEY) || 'auto'; } catch { /* modo privado */ }
if (pref !== 'light' && pref !== 'dark') pref = 'auto';

function apply() {
  const mode = pref === 'auto' ? (media && media.matches ? 'dark' : 'light') : pref;
  document.documentElement.dataset.theme = mode;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = BAR[mode];
}

export const themePref = () => pref;
export function setTheme(v) {
  pref = v === 'light' || v === 'dark' ? v : 'auto';
  try { if (pref === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, pref); } catch { /* modo privado */ }
  apply();
}

if (media) {
  if (media.addEventListener) media.addEventListener('change', apply);
  else if (media.addListener) media.addListener(apply); // Safari antigo
}
apply();
