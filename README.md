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

Luker med `TODO` som svar blir hoppet over og vises som «ikke klar ennå».

### Teste lokalt

```
python3 -m http.server 8000
```

Åpne http://localhost:8000/?dato=2026-12-05 for å se siden som om det var 5. desember
(`?dato=` virker bare lokalt, ikke på den publiserte siden).
