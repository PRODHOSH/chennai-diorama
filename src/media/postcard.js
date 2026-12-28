import { cfg } from './cloudinary.js';

/**
 * KOLAM POSTCARDS, composed entirely by Cloudinary.
 * The uploaded kolam PNG is the only asset; everything else on the card is a chain of
 * transformations on its delivery URL: pad to a postcard, text layers in Tamil and English
 * (Cloudinary renders Google fonts — it carries Arima, which covers Tamil, under its older name Arima Madurai), a postmark and a border.
 * The result is a single, permanent, shareable image URL.
 */

// Cloudinary text layers need commas and slashes double-escaped
const enc = (s) => encodeURIComponent(s).replace(/%2C/g, '%252C').replace(/%2F/g, '%252F');
const hex = (c) => String(c || '#5b6266').replace('#', '').slice(0, 6);

export const GREETINGS = {
  everyday: { ta: 'காலை வணக்கம்', en: 'A kolam drawn at dawn on a Chintadripet doorstep' },
  margazhi: { ta: 'மார்கழிக் காலை', en: 'A Margazhi morning, before the sun was up' },
  pongal: { ta: 'பொங்கல் நல்வாழ்த்துகள்', en: 'Happy Pongal. May the pot boil over all year' },
  deepavali: { ta: 'தீபாவளி நல்வாழ்த்துகள்', en: 'Happy Deepavali, and a lamp on every threshold' },
};

/**
 * @param publicId   the uploaded kolam
 * @param opts {greeting, from, bg, fg}
 */
export function postcardUrl(publicId, { greeting = 'everyday', from = '', bg = '#5b6266', fg = '#f7f7f2', format = 'jpg' } = {}) {
  const g = GREETINGS[greeting] || GREETINGS.everyday;
  const ink = hex(fg), text = (font, size, str, pos, extra = '') => `${extra}co_rgb:${ink},l_text:${encodeURIComponent(font)}_${size}:${enc(str)}/fl_layer_apply,${pos}`;
  const L = [
    // the kolam, on the right of an 1800 x 1100 card in the colour of its own floor
    'c_scale,w_1000', `c_pad,w_1800,h_1100,g_east,b_rgb:${hex(bg)}`,
    text('Arima Madurai', '108_bold', 'நம்ம சென்னை', 'g_north_west,x_100,y_110'),
    text('Arima Madurai', '58_bold', g.ta, 'g_south_west,x_104,y_360'),
    text('Arima Madurai', 38, g.en, 'g_south_west,x_104,y_230', 'w_620,c_fit,'),
  ];
  const name = String(from || '').trim().slice(0, 32);
  if (name) L.push(text('Arima Madurai', '38_bold', 'From ' + name, 'g_south_west,x_104,y_150'));
  // a postmark for Park Town, stamped by hand and so never straight
  L.push(text('Arima Madurai', '32_bold', 'CHENNAI 600 003', 'g_north_east,x_70,y_70', 'a_-8,o_85,'), `f_${format},q_auto`);
  return `https://res.cloudinary.com/${cfg.cloud}/image/upload/${L.join('/')}/${publicId}`;
}

/** a small version for previews / link cards */
export function postcardThumb(url) { return url.replace(`/f_jpg,q_auto/`, '/c_scale,w_900/f_auto,q_auto/'); }
