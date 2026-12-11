// Periodic table (F-030): all 118 elements and element numbers ↔ symbols. No DOM.
// number, symbol, English name, Swedish name, atomic mass (u; for elements without a stable isotope, the mass number of the longest-lived isotope)

const DATA = `1 H Hydrogen Väte 1.008
2 He Helium Helium 4.0026
3 Li Lithium Litium 6.94
4 Be Beryllium Beryllium 9.0122
5 B Boron Bor 10.81
6 C Carbon Kol 12.011
7 N Nitrogen Kväve 14.007
8 O Oxygen Syre 15.999
9 F Fluorine Fluor 18.998
10 Ne Neon Neon 20.180
11 Na Sodium Natrium 22.990
12 Mg Magnesium Magnesium 24.305
13 Al Aluminium Aluminium 26.982
14 Si Silicon Kisel 28.085
15 P Phosphorus Fosfor 30.974
16 S Sulfur Svavel 32.06
17 Cl Chlorine Klor 35.45
18 Ar Argon Argon 39.948
19 K Potassium Kalium 39.098
20 Ca Calcium Kalcium 40.078
21 Sc Scandium Skandium 44.956
22 Ti Titanium Titan 47.867
23 V Vanadium Vanadin 50.942
24 Cr Chromium Krom 51.996
25 Mn Manganese Mangan 54.938
26 Fe Iron Järn 55.845
27 Co Cobalt Kobolt 58.933
28 Ni Nickel Nickel 58.693
29 Cu Copper Koppar 63.546
30 Zn Zinc Zink 65.38
31 Ga Gallium Gallium 69.723
32 Ge Germanium Germanium 72.630
33 As Arsenic Arsenik 74.922
34 Se Selenium Selen 78.971
35 Br Bromine Brom 79.904
36 Kr Krypton Krypton 83.798
37 Rb Rubidium Rubidium 85.468
38 Sr Strontium Strontium 87.62
39 Y Yttrium Yttrium 88.906
40 Zr Zirconium Zirkonium 91.224
41 Nb Niobium Niob 92.906
42 Mo Molybdenum Molybden 95.95
43 Tc Technetium Teknetium 98
44 Ru Ruthenium Rutenium 101.07
45 Rh Rhodium Rodium 102.91
46 Pd Palladium Palladium 106.42
47 Ag Silver Silver 107.87
48 Cd Cadmium Kadmium 112.41
49 In Indium Indium 114.82
50 Sn Tin Tenn 118.71
51 Sb Antimony Antimon 121.76
52 Te Tellurium Tellur 127.60
53 I Iodine Jod 126.90
54 Xe Xenon Xenon 131.29
55 Cs Caesium Cesium 132.91
56 Ba Barium Barium 137.33
57 La Lanthanum Lantan 138.91
58 Ce Cerium Cerium 140.12
59 Pr Praseodymium Praseodym 140.91
60 Nd Neodymium Neodym 144.24
61 Pm Promethium Prometium 145
62 Sm Samarium Samarium 150.36
63 Eu Europium Europium 151.96
64 Gd Gadolinium Gadolinium 157.25
65 Tb Terbium Terbium 158.93
66 Dy Dysprosium Dysprosium 162.50
67 Ho Holmium Holmium 164.93
68 Er Erbium Erbium 167.26
69 Tm Thulium Tulium 168.93
70 Yb Ytterbium Ytterbium 173.05
71 Lu Lutetium Lutetium 174.97
72 Hf Hafnium Hafnium 178.49
73 Ta Tantalum Tantal 180.95
74 W Tungsten Volfram 183.84
75 Re Rhenium Rhenium 186.21
76 Os Osmium Osmium 190.23
77 Ir Iridium Iridium 192.22
78 Pt Platinum Platina 195.08
79 Au Gold Guld 196.97
80 Hg Mercury Kvicksilver 200.59
81 Tl Thallium Tallium 204.38
82 Pb Lead Bly 207.2
83 Bi Bismuth Vismut 208.98
84 Po Polonium Polonium 209
85 At Astatine Astat 210
86 Rn Radon Radon 222
87 Fr Francium Francium 223
88 Ra Radium Radium 226
89 Ac Actinium Aktinium 227
90 Th Thorium Torium 232.04
91 Pa Protactinium Protaktinium 231.04
92 U Uranium Uran 238.03
93 Np Neptunium Neptunium 237
94 Pu Plutonium Plutonium 244
95 Am Americium Americium 243
96 Cm Curium Curium 247
97 Bk Berkelium Berkelium 247
98 Cf Californium Californium 251
99 Es Einsteinium Einsteinium 252
100 Fm Fermium Fermium 257
101 Md Mendelevium Mendelevium 258
102 No Nobelium Nobelium 259
103 Lr Lawrencium Lawrencium 266
104 Rf Rutherfordium Rutherfordium 267
105 Db Dubnium Dubnium 268
106 Sg Seaborgium Seaborgium 269
107 Bh Bohrium Bohrium 270
108 Hs Hassium Hassium 277
109 Mt Meitnerium Meitnerium 278
110 Ds Darmstadtium Darmstadtium 281
111 Rg Roentgenium Röntgenium 282
112 Cn Copernicium Copernicium 285
113 Nh Nihonium Nihonium 286
114 Fl Flerovium Flerovium 289
115 Mc Moscovium Moskovium 290
116 Lv Livermorium Livermorium 293
117 Ts Tennessine Tennessin 294
118 Og Oganesson Oganesson 294`;

// No stable isotope and no standard atomic weight: the mass is a mass number.
const MASS_NUMBER = new Set([43, 61, ...Array.from({ length: 6 }, (_, i) => 84 + i), ...Array.from({ length: 26 }, (_, i) => 93 + i)]);

export const ELEMENTS = Object.freeze(DATA.split('\n').map((line) => {
  const [n, symbol, en, sv, mass] = line.split(' ');
  const number = Number(n);
  return Object.freeze({ number, symbol, en, sv, mass, massIsNumber: MASS_NUMBER.has(number) });
}));

const BY_SYMBOL = new Map(ELEMENTS.map((e) => [e.symbol.toUpperCase(), e]));

export const elementByNumber = (n) => ELEMENTS[n - 1] || null;
export const elementBySymbol = (s) => BY_SYMBOL.get(String(s).toUpperCase()) || null;

/** The mass as shown in tables: "12.011", or "[98]" for a mass number. */
export const formatMass = (e) => (e.massIsNumber ? `[${e.mass}]` : e.mass);

/** Every way to write a word as a row of element symbols, e.g. "CO" → [["C","O"], ["Co"]]. At most `limit` ways. */
export function splitIntoElements(word, limit = 12) {
  const w = String(word).toUpperCase();
  const out = [];
  const go = (i, acc) => {
    if (out.length >= limit) return;
    if (i === w.length) { out.push(acc.map((e) => e.symbol)); return; }
    for (const len of [1, 2]) {
      const e = BY_SYMBOL.get(w.slice(i, i + len));
      if (e && w.slice(i, i + len).length === len) go(i + len, [...acc, e]);
    }
  };
  go(0, []);
  return out;
}
