// Brainfuck and Ook! (an Ook program is Brainfuck written with the words Ook. Ook? Ook!).
// The interpreter has hard limits so a program that never ends cannot freeze the phone.

const CELLS = 30000;

/** Run a Brainfuck program. Throws an Error with code 'brackets' if the [ ] do not match. */
export function runBrainfuck(program, input = '', { maxSteps = 5_000_000, maxOutput = 100_000 } = {}) {
  const code = [...String(program)].filter((c) => '><+-.,[]'.includes(c));
  // Match the brackets first, so a missing ] is reported even if the loop would never be reached.
  const jump = new Array(code.length);
  const stack = [];
  code.forEach((c, i) => {
    if (c === '[') stack.push(i);
    else if (c === ']') {
      if (!stack.length) throw Object.assign(new Error('Unmatched ]'), { code: 'brackets' });
      const open = stack.pop();
      jump[open] = i; jump[i] = open;
    }
  });
  if (stack.length) throw Object.assign(new Error('Unmatched ['), { code: 'brackets' });

  const cells = new Uint8Array(CELLS); // Uint8Array wraps 0–255 by itself
  const bytes = [...String(input)].map((c) => c.charCodeAt(0) & 255);
  let inPos = 0; let ptr = 0; let pc = 0; let steps = 0; let stopped = '';
  const out = [];
  while (pc < code.length) {
    if (steps >= maxSteps) { stopped = 'steps'; break; }
    steps += 1;
    switch (code[pc]) {
      case '>': ptr = (ptr + 1) % CELLS; break;
      case '<': ptr = (ptr + CELLS - 1) % CELLS; break;
      case '+': cells[ptr] += 1; break;
      case '-': cells[ptr] -= 1; break;
      case '.': out.push(cells[ptr]); break;
      case ',': cells[ptr] = inPos < bytes.length ? bytes[inPos++] : 0; break;
      case '[': if (!cells[ptr]) pc = jump[pc]; break;
      default: if (cells[ptr]) pc = jump[pc]; // ]
    }
    pc += 1;
    if (out.length >= maxOutput) { stopped = 'output'; break; }
  }
  return { output: String.fromCharCode(...out), steps, stopped };
}

const OOK = {
  '.?': '>', '?.': '<', '..': '+', '!!': '-', '!.': '.', '.!': ',', '!?': '[', '?!': ']', '??': '',
};

/** The . ? ! signs of an Ook! text, from "Ook. Ook?" or from the short form ". ?". */
function ookSigns(text) {
  const s = String(text);
  const long = [...s.matchAll(/ook\s*([.?!])/gi)].map((m) => m[1]);
  return long.length ? long : [...s].filter((c) => '.?!'.includes(c));
}

/** True for Ook! text: the word Ook, or only . ? ! signs with at least one ? or !. */
export function looksLikeOok(text) {
  const s = String(text);
  if (/ook\s*[.?!]/i.test(s)) return true;
  const bare = s.replace(/\s/g, '');
  return bare.length > 0 && /^[.?!]+$/.test(bare) && /[?!]/.test(bare);
}

/** Ook! → Brainfuck. Throws an Error with code 'odd' if the signs do not come in pairs. */
export function ookToBrainfuck(text) {
  const signs = ookSigns(text);
  if (signs.length % 2) throw Object.assign(new Error('Odd number of Ook signs'), { code: 'odd' });
  let out = '';
  for (let i = 0; i < signs.length; i += 2) out += OOK[signs[i] + signs[i + 1]];
  return out;
}
