# AppJDR1

Table de jeu de rôle en ligne : campagnes, fiches dynamiques, cartes, dés, chat et initiative en temps réel.

## Stack

- **Client** : React 19, Vite 6, TypeScript, Tailwind 4, React Router 7, socket.io-client
- **Serveur** : Express 4, TypeScript, Prisma 6, PostgreSQL 16, socket.io
- **Auth** : JWT dans un cookie httpOnly, bcrypt

## Démarrage

1. Base de données :

   ```bash
   docker compose up -d
   ```

2. Variables d'environnement :

   ```bash
   cp server/.env.example server/.env
   ```

   Renseignez `JWT_SECRET` (obligatoire) et `DATABASE_URL`.

3. Installation et migration :

   ```bash
   cd server && npm install && npx prisma migrate deploy
   cd ../client && npm install
   ```

4. Lancement :

   ```bash
   npm run dev        # depuis server/ (port 3001)
   npm run dev        # depuis client/ (port 5173)
   ```

   Ou `start-app.bat` pour lancer serveur + client + ngrok.

Le premier compte inscrit devient administrateur.

## Scripts

| Dossier | Commande | Rôle |
|---|---|---|
| `server` | `npm run dev` | Serveur avec rechargement |
| `server` | `npm run build` | Compilation TypeScript |
| `server` | `npm test` | Tests unitaires (dés, filtrage) |
| `server` | `npm run prisma:migrate` | Nouvelle migration en développement |
| `server` | `npm run migrate:deploy` | Applique les migrations |
| `client` | `npm run dev` | Vite avec proxy vers 3001 |
| `client` | `npm run build` | Build de production |

Le proxy Vite lit `SERVER_URL` (par défaut `http://localhost:3001`).

## Production

Avec `NODE_ENV=production`, Express sert `client/dist` et les routes `/api` restent des réponses JSON. Construction :

```bash
cd client && npm run build
cd ../server && npm run build
NODE_ENV=production node dist/index.js
```

## Modèle de données

`User`, `Campaign`, `CampaignMember`, `SheetTemplate`, `Entity`, `InventoryItem`, `StatusEffect`, `Map`, `Article`, `ChatMessage`, `DiceRoll`, `InitiativeEntry`.

Deux niveaux de droits : rôle global `USER`/`ADMIN`, et rôle par campagne `GM`/`PLAYER`. Les fiches, champs et statuts cachés sont filtrés côté serveur.

## Licence

Aucune licence n'est définie pour le moment. Tous droits réservés par défaut.
