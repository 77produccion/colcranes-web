import { randomBytes, scryptSync } from 'node:crypto';
import { emitKeypressEvents } from 'node:readline';

if (!process.stdin.isTTY) {
  console.error('Ejecute este comando en una terminal interactiva. La contraseña no se recibe como argumento ni se guarda en archivos.');
  process.exit(1);
}

function hiddenPassword(prompt) {
  return new Promise(resolve => {
    let value = '';
    process.stdout.write(prompt);
    process.stdin.setRawMode(true);
    process.stdin.resume();
    const handle = (text, key = {}) => {
      if (key.ctrl && key.name === 'c') { process.stdin.setRawMode(false); process.exit(130); }
      if (key.name === 'return' || key.name === 'enter') {
        process.stdin.off('keypress', handle);
        process.stdin.setRawMode(false);
        process.stdin.pause();
        process.stdout.write('\n');
        resolve(value);
      } else if (key.name === 'backspace') value = value.slice(0, -1);
      else if (text && !key.ctrl && !key.meta && !/[\r\n\x1b]/.test(text)) value += text;
    };
    process.stdin.on('keypress', handle);
  });
}

emitKeypressEvents(process.stdin);
const password = await hiddenPassword('Nueva contraseña (mínimo 14 caracteres; no se mostrará): ');
if (password.length < 14 || password.length > 256) {
  console.error('Use entre 14 y 256 caracteres.');
  process.exit(1);
}
const confirmation = await hiddenPassword('Repita la contraseña: ');
if (password !== confirmation) { console.error('Las contraseñas no coinciden.'); process.exit(1); }
const salt = randomBytes(16).toString('hex');
console.log('\nCopie estos valores en las variables privadas de Vercel. No los suba a GitHub.\n');
console.log(`CONTACT_ADMIN_PASSWORD_HASH=${salt}:${scryptSync(password, salt, 64).toString('hex')}`);
console.log(`CONTACT_SESSION_SECRET=${randomBytes(32).toString('hex')}`);
