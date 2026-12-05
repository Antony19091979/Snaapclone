# Snaap 👻

**La messagerie éphémère française pour Windows 11.**
Prends un snap, publie une story, discute — et tout disparaît, comme il se doit.

![Snaap](build/icon.png)

## Télécharger

**[⬇️ Télécharger Snaap 1.1.0 pour Windows 11](../../releases/latest)**

Choisis ensuite :

| Fichier | Pour qui ? |
| --- | --- |
| `Snaap-Setup-1.1.0.exe` | Installation classique (raccourci sur le bureau et dans le menu Démarrer, désinstallation propre). |
| `Snaap-Portable-1.1.0.exe` | Aucune installation : un seul fichier `.exe` à double-cliquer. |

> ⚠️ L'application n'est pas signée par un certificat commercial. Au premier lancement, Windows 11 affiche « Windows a protégé votre ordinateur » : clique sur **Informations complémentaires**, puis **Exécuter quand même**.

**Le fichier n'est pas téléchargeable depuis ton poste ?** Double-clique sur
[`portable/Fabriquer-Snaap-Portable.bat`](portable/Fabriquer-Snaap-Portable.bat) :
il construit `Snaap-Portable-1.1.0.exe` directement sur ton PC (voir [`portable/LISEZMOI.txt`](portable/LISEZMOI.txt)).

**Version 1.1.0 — empreintes SHA-256** (vérifie ton téléchargement) :

| Fichier | SHA-256 |
| --- | --- |
| `Snaap-Portable-1.1.0.exe` | `d34d55727371ef318eaf4ad66b9d95b9cf83b062e9eef2839a1eacc8bf1a5b0d` |
| `Snaap-Setup-1.1.0.exe` | `1452501528503c0979c2855e811be748e0221718236a6aaedc24424dc9ddc57d` |

```powershell
Get-FileHash .\Snaap-Portable-1.1.0.exe -Algorithm SHA256
```

## Fonctionnalités

- 📸 **Snaps** — aperçu webcam **affiché en direct** dès l'activation, minuteur, flash, filtres, légende, durée d'affichage de 3 à 10 s. Le snap s'efface pour toujours une fois ouvert.
- ✨ **Stories** — publications visibles 24 h par tes amis, avec la liste des personnes qui les ont vues.
- 💬 **Discussions** — messages en temps réel, indicateur « écrit… », reçus de lecture, messages éphémères (24 h).
- 👥 **Amis** — recherche par pseudo, ajout par code ami (`SNAAP-XXXXXX`), demandes entrantes/sortantes.
- 🎨 **Profil** — nom affiché, statut, couleur et emoji d'avatar.
- 🪟 **Mode Duo** — deux comptes connectés côte à côte dans **la même fenêtre**, séparés par une barre déplaçable : joue les deux rôles et envoie-toi des snaps en direct pour tester l'app. (`Ctrl+D`, ou le bouton **Mode Duo** dans la barre latérale.)
- 🖥️ **Bureau Windows** — menu en français, notifications natives, plein écran, zoom, ouverture du dossier de données.
- 🔒 **100 % local** — le compte, les photos et les messages restent sur ton ordinateur, dans un dossier de données utilisateur. Aucun serveur distant, aucune publicité, aucun pistage.

## Captures d'écran

| Connexion | Appareil photo |
| --- | --- |
| ![Connexion](docs/01-connexion.png) | ![Appareil photo](docs/02-appareil-photo.png) |

| Capture d'un snap | Discussions |
| --- | --- |
| ![Capture](docs/03-capture.png) | ![Discussions](docs/05-discussions.png) |

| Stories | Amis |
| --- | --- |
| ![Stories](docs/06-stories.png) | ![Amis](docs/04-amis.png) |

| Snap en lecture | Mon profil |
| --- | --- |
| ![Lecteur](docs/07-lecteur-snap.png) | ![Profil](docs/08-profil.png) |

| Mode Duo — caméra dans un panneau | Mode Duo — deux sessions indépendantes |
| --- | --- |
| ![Caméra en mode Duo](docs/09-duo-camera.png) | ![Fenêtre Duo](docs/10-duo-window.png) |

## Mode Duo — deux comptes dans la même fenêtre

Le mode Duo ouvre une fenêtre unique coupée en deux : chaque moitié est une session Snaap
complète, avec **son propre compte** (jeton et données séparés). Idéal pour tester les snaps,
stories et discussions sans deuxième ordinateur.

- **Ouvrir** : bouton **Mode Duo** dans la barre latérale, lien sur l'écran de connexion,
  menu **Snaap → Mode double compte** ou `Ctrl+D`.
- **Barre centrale** : glisse-la pour ajuster la largeur des deux panneaux (le partage est mémorisé).
- **Boutons** : `Échanger` (inverser gauche/droite), `50/50`, `Plein écran`, `Fenêtre simple`.
- **Raccourcis** : `Alt+=` égaliser, `Alt+É` échanger, `Alt+Entrée` plein écran.
- Chaque panneau indique en haut le compte connecté ; l'icône ↻ recharge seulement ce panneau.
- Sous 720 px de large, les panneaux s'empilent automatiquement l'un au-dessus de l'autre.

Dans le navigateur, la même page est disponible sur `http://localhost:4173/duo.html`
(ou `?panneau=gauche` / `?panneau=droite` seuls, pour deux fenêtres distinctes).

## Démarrage rapide (développement)

```bash
npm install
npm start          # lance l'application de bureau (Electron)
npm run web        # ouvre l'interface dans le navigateur : http://localhost:4173
npm test           # tests automatiques du serveur (inscription, amis, snaps, stories)
```

### Construire l'installateur soi-même

```bash
npm run dist:win
```

Les fichiers `.exe` sont générés dans `release/`. La construction doit se faire sous Windows
(ou via le workflow GitHub Actions fourni dans `.github/workflows/build-windows.yml`).

## Architecture

```
main.js               Fenêtre Electron, menu français, démarrage du serveur local
preload.js            Pont sécurisé (contextIsolation) exposant l'adresse de l'API
server/
  app.js              API HTTP + fichiers statiques (modules natifs Node uniquement)
  store.js            Persistance JSON + médias, expiration (snaps, stories, messages)
  realtime.js         Notifications temps réel (WebSocket)
  standalone.js       Lancement du serveur seul (npm run web)
app/
  index.html          Interface (français)
  duo.html            Fenêtre mode Duo (deux panneaux)
  css/app.css         Thème sombre, accents jaune/rose
  css/duo.css         Mise en page des deux panneaux, séparateur
  js/api.js           Client d'API + WebSocket (session par panneau)
  js/ui.js            Helpers d'interface, toasts, modales
  js/camera.js        Webcam, minuteur, filtres
  js/app.js           Logique des vues et des interactions
  js/duo.js           Séparateur déplaçable, échange, plein écran
tests/api.test.js     Tests d'intégration de l'API
build/                Icônes (PNG, ICO, SVG)
```

### Sécurité

- Les mots de passe sont hachés avec **scrypt** et un sel aléatoire par compte.
- Les sessions sont des jetons aléatoires de 128 bits, valables 30 jours.
- Chaque média est protégé : seuls l'expéditeur et les destinataires (ou les amis, pour une story) peuvent le lire.
- Le rendu HTML échappe systématiquement les contenus utilisateur.
- La fenêtre Electron tourne avec `contextIsolation`, `sandbox` et sans accès Node.js.

### Vie privée et rétention

| Donnée | Durée de conservation |
| --- | --- |
| Snap | jusqu'à ouverture par tous les destinataires (max. 30 jours) |
| Story | 24 h |
| Message de discussion | 24 h |
| Session | 30 jours d'inactivité |

Un nettoyage automatique tourne toutes les 10 minutes et au démarrage.

## Licence

MIT — fais-en bon usage. 😉
