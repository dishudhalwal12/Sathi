# Self-hosted fonts

Latin / Devanagari subsets of four upstream variable fonts, served locally so the
production build and Docker image never depend on Google Fonts.

| File | Family | Upstream | License |
| --- | --- | --- | --- |
| `inter-latin.woff2` | Inter | https://github.com/rsms/inter | `OFL-Inter.txt` |
| `newsreader-latin.woff2` | Newsreader | https://github.com/productiontype/Newsreader | `OFL-Newsreader.txt` |
| `jetbrains-mono-latin.woff2` | JetBrains Mono | https://github.com/JetBrains/JetBrainsMono | `OFL-JetBrainsMono.txt` |
| `noto-sans-devanagari.woff2` | Noto Sans Devanagari | https://github.com/notofonts/devanagari | `OFL-NotoSansDevanagari.txt` |

Fetched from `fonts.gstatic.com` (variable-weight woff2). `app/globals.css` declares the
`@font-face` rules and unicode-ranges, so mixed Hindi/English text picks the right face.
