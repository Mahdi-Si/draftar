import mjxMhcM from './mjx-mhc-m.woff2';
import mjxMhcN from './mjx-mhc-n.woff2';
import mjxTexB from './mjx-tex-b.woff2';
import mjxTexBi from './mjx-tex-bi.woff2';
import mjxTexBrk from './mjx-tex-brk.woff2';
import mjxTexC from './mjx-tex-c.woff2';
import mjxTexCb from './mjx-tex-cb.woff2';
import mjxTexF from './mjx-tex-f.woff2';
import mjxTexFb from './mjx-tex-fb.woff2';
import mjxTexI from './mjx-tex-i.woff2';
import mjxTexLo from './mjx-tex-lo.woff2';
import mjxTexM from './mjx-tex-m.woff2';
import mjxTexMi from './mjx-tex-mi.woff2';
import mjxTexN from './mjx-tex-n.woff2';
import mjxTexOb from './mjx-tex-ob.woff2';
import mjxTexOs from './mjx-tex-os.woff2';
import mjxTexS3 from './mjx-tex-s3.woff2';
import mjxTexS4 from './mjx-tex-s4.woff2';
import mjxTexSo from './mjx-tex-so.woff2';
import mjxTexSs from './mjx-tex-ss.woff2';
import mjxTexSsb from './mjx-tex-ssb.woff2';
import mjxTexSsi from './mjx-tex-ssi.woff2';
import mjxTexV from './mjx-tex-v.woff2';
import mjxTexZero from './mjx-tex-zero.woff2';
import type { PaperFont } from './text';

/**
 * TrueType copies of the math fonts in Obsidian's MathJax, under the same names, so they replace Obsidian's copies.
 * Windows draws those too bold on a screen with few pixels, and in a PDF they would become Type 3 fonts.
 */
export const mathFonts: readonly PaperFont[] = Object.entries({
  'MJX-MHC-M': mjxMhcM,
  'MJX-MHC-N': mjxMhcN,
  'MJX-TEX-B': mjxTexB,
  'MJX-TEX-BI': mjxTexBi,
  'MJX-BRK': mjxTexBrk,
  'MJX-TEX-C': mjxTexC,
  'MJX-TEX-CB': mjxTexCb,
  'MJX-TEX-F': mjxTexF,
  'MJX-TEX-FB': mjxTexFb,
  'MJX-TEX-I': mjxTexI,
  'MJX-TEX-LO': mjxTexLo,
  'MJX-TEX-M': mjxTexM,
  'MJX-TEX-MI': mjxTexMi,
  'MJX-TEX-N': mjxTexN,
  'MJX-TEX-OB': mjxTexOb,
  'MJX-TEX-OS': mjxTexOs,
  'MJX-TEX-S3': mjxTexS3,
  'MJX-TEX-S4': mjxTexS4,
  'MJX-TEX-SO': mjxTexSo,
  'MJX-TEX-SS': mjxTexSs,
  'MJX-TEX-SSB': mjxTexSsb,
  'MJX-TEX-SSI': mjxTexSsi,
  'MJX-TEX-V': mjxTexV,
  'MJX-TEX-ZERO': mjxTexZero,
}).map(([family, url]) => ({ family, url, weight: '400', style: 'normal' }));
