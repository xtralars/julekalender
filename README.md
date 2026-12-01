xtralars.github.io/julekalender

## Slik legger du inn luker

Alt ligger på GitHub Pages – ingen Firebase. Ingenting om en luke (spørsmål, hint, lyd eller svar)
kan leses før luka åpner.

1. **Lydfil:** Legg opptaket i `lydfiler/2026/`, f.eks. `luke7.m4a`.
   Hele `lydfiler/` er privat og blir aldri lastet opp – bare krypterte kopier publiseres.
2. **Svar og tekst:** Fyll ut luka i `content/days-2026.json`.
   Denne fila er privat – den ligger bare på din maskin og blir aldri lastet opp (står i `.gitignore`).
   Ta gjerne en backup av den, `content/secret.key` og `lydfiler/` et annet sted.
   - `audioFileRef` peker på lydfila, f.eks. `lydfiler/2026/luke7.m4a`.
   - `acceptedAnswers` er valgfri: andre svar som også godtas, f.eks. `["Monsen"]`.
   - `revealAnswer` er en vanlig YouTube-lenke.
3. **Bygg:** Kjør `python3 build.py`. Det lager `data/days-2026.json` og krypterte lydfiler i `data/lyd/`.
4. **Publiser:** Commit og push `data/`.

## Nøkler som publiseres hver natt

Alt er låst med nøkler per dag. GitHub publiserer dem automatisk (`release.py`, kjøres av
`.github/workflows/pages.yml`) ved hver push og litt over midnatt:

- **Åpne-nøkkel** når luka åpner: låser opp spørsmål, hint og lyd.
- **Fasit-nøkkel** når dagen er over: da får tidligere luker en «Vis fasit»-knapp.
  Man kan fortsatt høre låta og gjette før man ser fasiten.

Nøklene lages fra `content/secret.key` (lages av `build.py` første gang, ta backup!), som også må
ligge på GitHub:

1. GitHub → repoet → **Settings → Secrets and variables → Actions → New repository secret**
   - Name: `RELEASE_KEY`
   - Secret: innholdet i `content/secret.key`
2. GitHub → repoet → **Settings → Pages → Build and deployment → Source: GitHub Actions**

Mistet nøkkelen? Slett `content/secret.key`, kjør `python3 build.py` på nytt, push, og legg
den nye nøkkelen inn som `RELEASE_KEY`.

Luker med `TODO` som svar blir hoppet over og vises som «ikke klar ennå».

### Teste lokalt

```
python3 -m http.server 8000
```

Åpne http://localhost:8000/?dato=2026-12-05 for å se siden som om det var 5. desember
(`?dato=` virker bare lokalt, ikke på den publiserte siden).

Kjør først `python3 release.py --dato 2026-12-05` for å lage nøklene lokalt – uten dem er lukene låst.
Fila den lager blir aldri lastet opp (står i `.gitignore`).
