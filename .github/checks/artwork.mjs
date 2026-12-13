import { Resvg } from '@resvg/resvg-js'
import fs from 'node:fs'
import toIco from 'png-to-ico'
function render(name, body, size) {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    size +
    '" height="' +
    size +
    '" viewBox="0 0 512 512">' +
    body +
    '</svg>'
  fs.writeFileSync('desktop/' + name + '.png', new Resvg(svg).render().asPng())
}
fs.writeFileSync('desktop/icon.ico', await toIco('desktop/icon.png'))
const repeat = (count, fn) => Array.from({ length: count }, (_, i) => fn(i)).join('')
render(
  'cover',
  `<defs>
<linearGradient id="sky" x2="0" y2="1"><stop stop-color="#171235"/><stop offset=".28" stop-color="#7339a7"/><stop offset=".55" stop-color="#ea579c"/><stop offset=".66" stop-color="#ffab63"/><stop offset=".71" stop-color="#5c1b87"/><stop offset="1" stop-color="#151136"/></linearGradient>
<linearGradient id="sun" x2="0" y2="1"><stop stop-color="#fff5ae"/><stop offset="1" stop-color="#ff547d"/></linearGradient>
<clipPath id="s"><circle cx="266" cy="226" r="131"/></clipPath>
</defs><rect width="512" height="512" fill="url(#sky)"/>
${repeat(115, (i) => '<circle fill="#ffe6ff" cx="' + ((i * 357) % 509) + '" cy="' + ((i * i * 289) % 200) + '" r="' + ((i % 4) * 0.5 + 0.5) + '"/>')}
<g clip-path="url(#s)"><rect width="512" height="350" fill="url(#sun)"/>${repeat(9, (i) => '<rect x="110" y="' + (185 + i * 16) + '" width="310" height="' + (i + 1) + '" fill="#d44892"/>')}</g>
<path d="M0 174l99 87 35-23 59 43 20-10 39 28 32-9 55-34 11 6 65-61 97 55V350H0" fill="#522073"/>
<path d="M0 209l48-42 73 95 21-6 57 48 38 14 76-12 102-75 16 8 81-80v185H0" fill="#27133e"/>
<path d="M48 167l44 108-35-50 19 52-49-69 21 10zm464-8-66 124 7-35-53 47zM141 256l58 48-46-22z" fill="#863ba1"/>
<path d="M0 250l137 63 90 14 101-4 88-25 96-70v119H0" fill="#170d32"/>
<g stroke="#c245ca" stroke-width="2" opacity=".68">${repeat(21, (i) => '<path d="M' + (206 + 5 * i) + ' 343L' + (256 + 86 * (i - 10)) + ' 512"/>')}${repeat(10, (i) => '<path d="M0 ' + (344 + 2 * i * i) + 'h512"/>')}</g>
<path d="M242 344h28l123 168H108z" fill="#180d32" stroke="#ff86c8" stroke-width="4"/>
<path d="M256 345v12m0 14v27m0 28v56" stroke="#ffbada" stroke-width="5"/>`,
  512,
)
