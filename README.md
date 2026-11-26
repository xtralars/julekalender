xtralars.github.io/julekalender

## Slik legger du inn luker

Alt ligger på GitHub Pages – ingen Firebase. Svarene publiseres aldri som tekst.

1. **Lydfil:** Legg opptaket i `lydfiler/2026/` som `lukeN.m4a` (f.eks. `luke5.m4a`).
   Ikke bruk sangtittelen i filnavnet. (Filer rett i `lydfiler/` blir aldri lastet opp.)
2. **Svar og tekst:** Fyll ut luka i `content/days-2026.json`.
   Denne fila er privat – den ligger bare på din maskin og blir aldri lastet opp (står i `.gitignore`).
   Ta gjerne en backup av den et annet sted.
   - `acceptedAnswers` er valgfri: andre svar som også godtas, f.eks. `["Monsen"]`.
   - `revealAnswer` er en vanlig YouTube-lenke.
   - Hintene publiseres som vanlig tekst, så ikke skriv svaret i et hint.
3. **Bygg:** Kjør `python3 build.py`. Det lager `data/days-2026.json`, der svaret
   og videoen er kryptert med svaret selv som nøkkel.
4. **Publiser:** Commit og push `data/days-2026.json` og nye lydfiler.

## Fasit for luker som er over

Hver natt litt over midnatt publiserer GitHub automatisk nøklene for lukene som er over
(`release.py`, kjøres av `.github/workflows/pages.yml`). Da viser siden fasit og video for
gårsdagens luker, mens dagens luke fortsatt må gjettes.

Nøkkelen ligger i `content/secret.key` (lages av `build.py` første gang, ta backup!) og må
også ligge på GitHub:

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

For å teste fasit for tidligere luker, kjør først `python3 release.py --dato 2026-12-05`.
Fila den lager blir aldri lastet opp (står i `.gitignore`).
