# Snaap 👻

**La messagerie éphémère française pour Windows 11.**
Prends un snap, publie une story, discute — et tout disparaît, comme il se doit.

![Snaap](build/icon.png)

## Télécharger

**[⬇️ Télécharger Snaap 1.2.0 pour Windows 11](../../releases/latest)**

Choisis ensuite :

| Fichier | Pour qui ? |
| --- | --- |
| `Snaap-Setup-1.2.0.exe` | Installation classique (raccourci sur le bureau et dans le menu Démarrer, désinstallation propre). |
| `Snaap-Portable-1.2.0.exe` | Aucune installation : un seul fichier `.exe` à double-cliquer. |

> ⚠️ L'application n'est pas signée par un certificat commercial. Au premier lancement, Windows 11 affiche « Windows a protégé votre ordinateur » : clique sur **Informations complémentaires**, puis **Exécuter quand même**.

**Le fichier n'est pas téléchargeable depuis ton poste ?** Double-clique sur
[`portable/Fabriquer-Snaap-Portable.bat`](portable/Fabriquer-Snaap-Portable.bat) :
il construit `Snaap-Portable-1.2.0.exe` directement sur ton PC (voir [`portable/LISEZMOI.txt`](portable/LISEZMOI.txt)).

**Version 1.2.0 — empreintes SHA-256** :

| Fichier | Taille | SHA-256 |
| --- | --- | --- |
| `Snaap-Portable-1.2.0.exe` | 110 830 426 octets | `e5428206b9128287f669fff0fd083f781db1e37377770e91a75e938b5397890e` |
| `Snaap-Setup-1.2.0.exe` | 121 778 273 octets | `ecda799be263d3570f4923f33864b908206649ecf3cdaa284dbef1d7acbe79e2` |

```powershell
Get-FileHash .\Snaap-Portable-1.2.0.exe -Algorithm SHA256
```

## Fonctionnalités

- 📸 **Snaps** — aperçu webcam **affiché en direct** dès l'activation, minuteur, flash, légende, durée d'affichage de 3 à 10 s. Le snap s'efface pour toujours une fois ouvert.
- 🎭 **18 effets** — filtres classiques, **accessoires 3D** (couronne, chapeau, lunettes, oreilles de lapin, visière néon, auréole, yeux de robot), **réalité augmentée** et **effets IA** (portrait flou, vision thermique, pixel art, BD, étincelles). Tout est calculé sur ton PC, gratuitement.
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

| Carrousel d'effets | Couronne 3D |
| --- | --- |
| ![Effets](docs/11-filtres-ar.png) | ![Couronne 3D](docs/12-couronne-3d.png) |

| Visière néon (réalité augmentée) | Vision thermique (IA) |
| --- | --- |
| ![Visière](docs/13-arete-augmentee.png) | ![Thermique](docs/14-vision-thermique.png) |

| Portrait flou (IA locale) | Réglages + diagnostic caméra |
| --- | --- |
| ![Portrait flou](docs/15-portrait-ia.png) | ![Réglages](docs/16-reglages-camera.png) |

## Caméra, effets 3D, réalité augmentée et IA

### La caméra
L'aperçu est dessiné dans un `<canvas>` alimenté en temps réel. Le démarrage est
volontairement robuste, car une webcam Windows peut échouer pour plusieurs raisons :

1. **Liste des caméras** puis **contraintes en cascade** : la caméra choisie
   (1280 × 960) → caméra par défaut → format libre → n'importe quel flux. Un
   refus explicite n'est jamais contourné : on explique quoi faire.
2. **Messages d'erreur précis et actionnables** : accès refusé (avec le chemin
   Windows à ouvrir), caméra déjà utilisée par une autre application, aucune
   caméra, format non pris en charge.
3. **Bouton « Réessayer »** sous l'aperçu et panneau **Réglages caméra** avec
   un **test pas à pas** : contexte, API, moteur AR, moteur IA, liste des
   caméras, flux vidéo, résolution réelle, erreur éventuelle.
4. **Autorisations Electron explicites** : Snaap autorise `media`, `camera` et
   `microphone` pour ses propres pages, et vérifie l'état de la caméra côté
   Windows (`systemPreferences.getMediaAccessStatus`).
5. **Fluidité réglable** : élevée / équilibrée / économique. En mode Duo ou dans
   une petite fenêtre, la qualité baisse automatiquement pour rester fluide.
6. **Choix de la caméra**, miroir, suivi du visage et AR activable/désactivable
   depuis les réglages.

### Notre moteur maison (`app/js/ar-engine.js`)
Aucune bibliothèque externe, aucun envoi de données, aucun compte :

- **Suivi du visage** : masque de peau en YCbCr, **fenêtre glissante** qui
  cherche l'amas de peau le plus dense, puis **score d'anatomie** (un visage
  contient des zones sombres — sourcils, yeux — dans sa partie haute, contrairement
  à une lampe ou un mur beige). Lissage temporel et détection de la **ligne des
  yeux** pour placer les accessoires au pixel près.
- **Moteur 3D** : mini-pipeline de rendu maison — rotation XYZ, projection
  perspective, **tri des facettes** (algorithme du peintre), élimination des
  faces arrière et éclairage directionnel. Les modèles (couronne, haut-de-forme,
  lunettes, oreilles, visière) sont générés en code, sans fichier externe.
- **Suivi des mains** : détection de peau dans la moitié basse de l'image, pour
  les effets d'explosion.
- **Effets 2D** : auréole, yeux de robot, étincelles, réticule thermique.
- **Effets « pixel »** : vision thermique, pixel art, BD — traitement image par
  image sur une copie de travail.

### Les 18 effets
| Catégorie | Effets |
| --- | --- |
| Filtres | Aucun, Sépia, Noir & blanc, Vif, Doux |
| Réalité augmentée / 3D | Couronne 3D, Chapeau 3D, Lunettes 3D, Oreilles de lapin, Masque néon, Auréole, Yeux de robot, Explosion (main) |
| Intelligence artificielle | Portrait flou, Étincelles, Vision thermique, Pixel art, BD / Comic |

### IA gratuite, deux niveaux
- **Moteur local (par défaut)** : celui décrit ci-dessus. Gratuit, instantané,
  100 % hors ligne, aucune dépendance — il tourne même sans Internet.
- **IA avancée (facultative)** : bouton « IA avancée » dans le carrousel. Il
  télécharge une seule fois le modèle **MediaPipe Face Landmarker** (Google,
  gratuit, licence Apache 2.0) depuis un CDN public, puis exécute le suivi
  précis dans le navigateur. **Aucune image n'est envoyée** : seuls les fichiers
  du modèle sont téléchargés. En cas d'échec (hors ligne, réseau bloqué), Snaap
  revient automatiquement au moteur local.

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
  js/camera.js        Webcam, aperçu canvas, capture, diagnostic
  js/ar-engine.js     Moteur maison : suivi du visage, 3D, effets, IA locale
  js/ai-engine.js     Chef d'orchestre IA (local + MediaPipe facultatif)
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
