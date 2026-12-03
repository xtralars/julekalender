xtralars.github.io/julekalender

## Slik legger du inn luker

Alt ligger på GitHub Pages – ingen Firebase. Svarene publiseres aldri som tekst.

1. **Lydfil:** Legg opptaket i `lydfiler/2026/`, f.eks. `luke7.m4a`.
   Hele `lydfiler/` er privat – `build.py` publiserer en kopi med et tilfeldig navn i `data/lyd/`.
2. **Svar og tekst:** Fyll ut luka i `content/days-2026.json`.
   Denne fila er privat – den ligger bare på din maskin og blir aldri lastet opp (står i `.gitignore`).
   Ta gjerne en backup av den, `content/secret.key` og `lydfiler/` et annet sted.
   - `audioFileRef` peker på lydfila, f.eks. `lydfiler/2026/luke7.m4a`.
   - `acceptedAnswers` er valgfri: andre svar som også godtas, f.eks. `["Monsen"]`.
   - `revealAnswer` er en vanlig YouTube-lenke.
   - Spørsmål og hint kan leses i nettleseren før luka åpner, så ikke skriv svaret i et hint.
3. **Bygg:** Kjør `python3 build.py`. Det lager `data/days-2026.json` (svaret og videoen kryptert
   med svaret selv som nøkkel) og kopierer lydfilene til `data/lyd/`.
4. **Publiser:** Commit og push `data/`.

## «Vis fasit» for luker som er over

Lukene åpner ved midnatt helt av seg selv. Fasiten for tidligere luker låses opp med en nøkkel
per dag, som GitHub publiserer (`release.py`, kjøres av `.github/workflows/pages.yml`) ved hver
push og jevnlig gjennom døgnet. GitHub kan være sen med dette – da kommer fasiten litt senere,
men man kan fortsatt høre låta og gjette. Vil du publisere med en gang: GitHub → **Actions →
Publiser siden → Run workflow**.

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

For å teste «Vis fasit» lokalt, kjør først `python3 release.py --dato 2026-12-05`.
Fila den lager blir aldri lastet opp (står i `.gitignore`).
