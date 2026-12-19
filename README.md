# usage-band

Affiche en permanence l'utilisation de Claude dans Claude Code : la limite de la session actuelle (5 heures) avec le temps restant avant réinitialisation, et l'utilisation de la semaine (« Cette semaine ») avec la date de réinitialisation. Un bandeau discret au-dessus de la zone de saisie, avec des jauges vertes, orange au-delà de 75 % et rouges au-delà de 90 %, et un indicateur de rythme qui prévient si la limite sera atteinte avant la réinitialisation (« À ce rythme, limite à 16h40 »).

La commande `/utilisation` masque ou réaffiche le bandeau. Les réglages (seuils, fuseau horaire, barre d'état) sont en haut de `hooks/register.tsx`.

## Installation

Dans une session Claude Code en terminal :

```
/plugin install usage-band --marketplace HoloriumDexStick/usage-band
```

Depuis un shell :

```bash
claude plugin install usage-band --marketplace HoloriumDexStick/usage-band
```

Dans l'app de bureau : cliquer sur **+** à côté de la zone de saisie, puis **Plugins**, **Add marketplace** avec `HoloriumDexStick/usage-band`, puis **Add plugin**.
