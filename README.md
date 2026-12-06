# Snaap 👻

**La messagerie éphémère française pour Windows 11.**
Prends un snap, publie une story, discute — et tout disparaît, comme il se doit.

![Snaap](build/icon.png)

## Télécharger

**[⬇️ Télécharger Snaap 1.5.6 (Windows 11 + Android)](../../releases/latest)**

Choisis ensuite :

| Fichier | Pour qui ? |
| --- | --- |
| `Snaap-Setup-1.5.6.exe` | Installation classique (raccourci sur le bureau et dans le menu Démarrer, désinstallation propre). |
| `Snaap-Portable-1.5.6.exe` | Aucune installation : un seul fichier `.exe` à double-cliquer. |
| `Snaap-1.5.6-android.apk` | **Téléphone ou tablette Android 15, 16 ou 17** — l'application complète, serveur inclus. |

> ⚠️ L'application n'est pas signée par un certificat commercial. Au premier lancement, Windows 11 affiche « Windows a protégé votre ordinateur » : clique sur **Informations complémentaires**, puis **Exécuter quand même**.

**Le fichier n'est pas téléchargeable depuis ton poste ?** Double-clique sur
[`portable/Fabriquer-Snaap-Portable.bat`](portable/Fabriquer-Snaap-Portable.bat) :
il construit `Snaap-Portable-1.5.6.exe` directement sur ton PC (voir [`portable/LISEZMOI.txt`](portable/LISEZMOI.txt)).

**Empreintes SHA-256** : elles figurent dans les
[notes de chaque release](../../releases/latest). La CI les recalcule à chaque
tag : aucun binaire n'est publié sans son empreinte.

```powershell
Get-FileHash .\Snaap-Portable-1.5.6.exe -Algorithm SHA256
```

## 📱 Snaap sur Android (APK autonome)

Snaap existe aussi en **APK pour Android 15, 16 et 17** (et fonctionne dès
Android 8). Le fichier s'installe directement, sans Play Store.

### Ce qui rend cette version spéciale
**Le serveur Snaap tourne dans le téléphone.** Ce n'est pas un client connecté à
un PC : l'APK embarque le serveur Node.js (**Node.js mobile**) et l'interface
exacte de la version Windows. Tu crées ton compte, tu ajoutes des amis, tu
envoies des snaps : tout se passe sur l'appareil, sans PC allumé, sans compte
en ligne.

| Ce qui fonctionne | Détail |
| --- | --- |
| 📸 **Caméra** | caméra avant/arrière, flash, minuteur, 18 effets 3D/AR/IA |
| 🪄 **Studio IA** | images, GIF et vidéos générés sur le téléphone (50 i/s mesurés sur écran de téléphone) |
| 👻 **Snaps éphémères** | la purge à l'échéance exacte fonctionne aussi sur mobile |
| 👀 **Reçus de lecture** | même tableau en direct que sur Windows |
| 🗺️ **Carte** | GPS du téléphone en temps réel, suivi des amis |
| ✨ **Stories, amis, discussions** | tout, avec les mêmes données locales |

### Installation (2 minutes)
1. Télécharge **`Snaap-1.5.6-android.apk`** sur la page [Releases](../../releases/latest).
2. Ouvre le fichier. Android affiche « Pour ta sécurité, ton téléphone n'est pas
   autorisé à installer des applications inconnues » : touche **Paramètres**, puis
   autorise l'application (Gmail, Chrome, Fichiers…) à installer.
3. Touche **Installer**, puis **Ouvrir**.
4. Accepte la **caméra** et la **localisation** : sans elles, pas de snaps ni de
   carte (tu peux les refuser et tout de même utiliser le Studio et les
   discussions).
5. Une notification discrète « Snaap est actif » reste affichée : c'est le
   serveur qui tourne pour que les snaps s'effacent à l'heure, **même si tu
   quittes l'application**.

Si l'application ne s'ouvrait pas, un **écran de diagnostic** s'affiche
maintenant avec la cause exacte et un bouton **« Copier le rapport »** : il n'y
a plus de fermeture silencieuse. Toucher la notification « Snaap est actif »
rouvre ce rapport à tout moment.

> L'APK n'est pas signé par un certificat commercial : Android peut afficher un
> avertissement lors de l'installation, comme pour tout logiciel hors Play Store.
> L'application ne demande aucune permission inutile : **caméra, position,
> notifications** — et rien d'autre.

### Comment c'est construit (pour les curieux)
- `android/` : projet Gradle complet, **zéro dépendance tierce** côté Java.
- `android/app/src/main/nodejs/` : le serveur (`server/app.js`, `store.js`,
  `realtime.js`) **copié tel quel** par `scripts/prepare-android.mjs`, avec une
  vérification qui refuse tout code incompatible avec Node 12.
- `MainActivity.java` : WebView plein écran qui charge `http://127.0.0.1:4173`
  (le serveur local), avec caméra, géolocalisation et bouton retour Android.
- `SnaapServer.java` : service de premier plan (conforme Android 15) pour que la
  purge des snaps survive au changement d'application.
- `node_runner.cpp` : passerelle JNI de 40 lignes qui lance Node.
- `.github/workflows/build-android.yml` : construit, signe et vérifie l'APK à
  chaque tag, puis le joint à la release.
- `android/app/libnode/` : moteur Node 12.19 (`libnode.so` par architecture,
  compressé) livré **hors git** ; la CI le décompresse, ou le récupère depuis
  le paquet npm officiel `nodejs-mobile-cordova` s'il manque.
- `scripts/release-section.mjs` : les workflows Android et Windows publient
  **chacun leur section** du texte de release, sans s'effacer mutuellement.

### Réparé en 1.5.6 : le démarrage
Cinq défauts cumulés faisaient se fermer l'application aussitôt ouverte. Ils sont
tous corrigés et désormais couverts par des contrôles automatiques en CI :

| Défaut | Correction |
| --- | --- |
| `System.loadLibrary("node")` alors que les fonctions natives sont dans `libsnaap_node.so` | on charge `libnode.so` puis `libsnaap_node.so`, erreurs capturées |
| arguments du moteur Node non contigus, `NODE_PATH` absent | passerelle JNI réécrite selon la référence nodejs-mobile |
| `require('node:fs')` → absent du Node 12 embarqué | `require('fs')` partout, vérifié par `prepare-android.mjs` |
| module `ws` (temps réel) jamais inclus dans l'APK | `ws` 7.5.10 embarqué, présence vérifiée dans l'APK |
| service d'arrière-plan relançant Node une 2ᵉ fois | le service ne démarre plus Node ; l'application fonctionne même s'il est refusé |

### Interface téléphone
La même interface que sur ordinateur, mais adaptée : barre d'onglets en bas
(Caméra, Carte, Studio, Chat, Stories, Amis), encoches gérées, textes tactiles
(« Touche la carte »), caméra avant/arrière, réglage de fluidité à 0,5 par
défaut, clavier qui masque la barre d'onglets pendant la saisie.

## Nouveautés de la 1.5 et de l’APK Android

- 📱 **Version Android** — un **APK autonome** pour Android 15, 16 et 17 : le
  serveur Snaap tourne **dans le téléphone**, l'interface passe en barre
  d'onglets tactile, la caméra avant/arrière et le GPS du téléphone sont
  exploités. Aucun PC requis, aucune donnée envoyée sur Internet.
- ⏳ **Snaps à destruction garantie côté serveur** — le délai d'affichage est
  désormais armé par le **serveur** au moment de l'ouverture, pas seulement par
  le navigateur, et une **purge ciblée s'exécute à l'échéance exacte** : le
  fichier média est effacé du disque, seul un reçu sans contenu subsiste. Fermer la fenêtre, couper le Wi‑Fi, tuer l'application ou
  éteindre le PC pendant la lecture **n'y change rien** : à l'échéance, le snap
  et son média sont supprimés du disque par le serveur, et il disparaît de la
  boîte de réception. Snapchat s'appuie sur le client ; Snaap ne le peut pas.
- 👀 **Tableau de reçus de lecture en direct** — une carte **Reçus de lecture**
  dans l'onglet Discussions liste **tous** tes snaps envoyés et leur état
  (envoyé, ouvert, tout lu), mis à jour instantanément quand l'ami ouvre, avec
  une notification « 👀 … a ouvert ton snap ». Snapchat n'affiche ces
  informations qu'à l'intérieur de chaque conversation.
- 🪄 **Studio IA plus fidèle** — l'analyse du prompt détecte maintenant les
  **relations entre objets** (« un chat **sur** des montagnes », « un château
  **derrière** des arbres ») et place chaque élément au bon endroit, avec un
  bouton **« Améliorer mon prompt »** qui réécrit une demande courte en prompt
  détaillé à la façon des grands assistants.
- 🗺️ **Carte** — recherche de ville qui **zoome vraiment** sur la ville trouvée,
  redimensionnement fiable du plan et zoom stable pendant les rafraîchissements
  de position.
- 📍 **Localisation en temps réel corrigée** — suivi GPS continu, position mise
  à jour chez les amis **sans recharger** (vérifié sur deux comptes), et le
  statut ne se coupe plus après un déplacement.
- 🎯 **Filtres et AR mieux alignés** — les accessoires se posent au centre exact
  du visage détecté.

## 📲 Le même compte sur plusieurs appareils (nouveau en 1.5.5)

> **1.5.6** corrige le compte partagé : une coupure réseau ou un jeton expiré
> affichait « Erreur interne du serveur » et l'échec passait inaperçu. Le
> message est maintenant précis, et un bandeau persistant prévient quand le
> compte partagé n'a pas pu être créé (avec un bouton vers les Réglages).

Un dépôt GitHub privé — gratuit, créé par toi en deux minutes — sert de
**serveur de comptes** : tu retrouves ton compte sur un autre téléphone ou sur
Windows, avec tes amis, tes snaps, tes discussions et tes stories.

- 🔑 **Ton mot de passe ne part jamais.** Seul un vérificateur **PBKDF2-SHA256
  (210 000 tours)** est déposé ; il ne permet pas de remonter au mot de passe.
- 🔒 **Données chiffrées** dans un coffre **AES-256-GCM** dont la clé dérive du
  mot de passe. Même quelqu'un qui lirait le dépôt ne verrait rien.
- 🔄 **Synchronisation à la demande** (bouton dans les Réglages) : la version
  la plus récente gagne, les suppressions sont mémorisées, et chaque photo
  n'est envoyée qu'une fois.
- 🆕 La création du compte en ligne se fait **automatiquement à l'inscription**
  si le dépôt est configuré — rien d'autre à faire.
- 🛠️ **Corrigé :** la barre d'onglets du téléphone débordait et rendait les
  Réglages inaccessibles ; les Réglages ont désormais leur onglet.

Guide pas à pas : **[GUIDE-COMPTES.md](GUIDE-COMPTES.md)**.

## Fonctionnalités

- 📸 **Snaps** — aperçu webcam **affiché en direct** dès l'activation, minuteur, flash, légende, durée d'affichage de 3 à 10 s. Le snap s'efface pour toujours une fois ouvert.
- 🎭 **18 effets** — filtres classiques, **accessoires 3D** (couronne, chapeau, lunettes, oreilles de lapin, visière néon, auréole, yeux de robot), **réalité augmentée** et **effets IA** (portrait flou, vision thermique, pixel art, BD, étincelles). Tout est calculé sur ton PC, gratuitement.
- 🪄 **Studio IA génératif** — une vraie usine à images, vidéos et GIF **gratuite et 100 % locale** : 17 styles, 24 objets dessinés, palettes dictées par le prompt, aperçu **en direct**, export PNG haute résolution, GIF animé, vidéo WebM et envoi direct en snap. Aucun compte, aucune clé d'API, aucune requête réseau.
- 🗺️ **Carte des amis** — façon Snap Map : ton **Bitmoji** dessiné en SVG apparaît sur un planisphère vectoriel, avec la position partagée de tes amis. **Suivi GPS en temps réel** (tes amis te suivent sans recharger), partage limité dans le temps, **mode fantôme**, recherche de ville qui zoome sur place et repli par clic sur la carte quand la géolocalisation est bloquée.
- 🧑‍🎨 **Bitmoji maison** — avatar personnalisable (carnation, cheveux, coiffure, tenue, accessoire, expression), dessiné localement, utilisé dans le profil, les amis, les discussions et la carte.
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

| Studio IA — nébuleuse | Studio IA — océan |
| --- | --- |
| ![Studio nébuleuse](docs/17-studio-ia.png) | ![Studio océan](docs/18-studio-ocean.png) |

| Studio IA — pixel art | Studio IA — galerie |
| --- | --- |
| ![Studio pixel art](docs/19-studio-pixel.png) | ![Studio galerie](docs/20-studio-galerie.png) |

| Studio IA — format story (9:16) | Studio IA — objets nommés |
| --- | --- |
| ![Studio story](docs/21-studio-story.png) | ![Studio objets](docs/24-studio-objets.png) |

| Carte des amis | Fiche d'un ami |
| --- | --- |
| ![Carte des amis](docs/22-carte-amis.png) | ![Fiche ami](docs/25-fiche-ami.png) |

| Mon Bitmoji | |
| --- | --- |
| ![Bitmoji](docs/23-bitmoji.png) | |

| Reçus de lecture en direct | Studio : « un chat sur des montagnes » |
| --- | --- |
| ![Reçus de lecture](docs/26-reçus-lecture.png) | ![Studio relations](docs/27-studio-relations.png) |

| Carte zoomée sur une ville |
| --- |
| ![Carte zoom](docs/28-carte-zoom.png) |

| Android — caméra | Android — discussions |
| --- | --- |
| ![Android caméra](docs/29-android-camera.png) | ![Android discussions](docs/30-android-discussions.png) |

| Android — Studio IA | Android — carte |
| --- | --- |
| ![Android Studio](docs/31-android-studio.png) | ![Android carte](docs/32-android-carte.png) |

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

## Studio IA — des images, des vidéos et des GIF, gratuitement

Le **Studio IA** (nouveau dans la 1.3.0, accessible sans compte depuis la 1.3.1, fidèle au prompt depuis la 1.4.0) est un générateur complet qui tourne
entièrement dans le navigateur ou dans l'application : **aucun serveur, aucune
clé d'API, aucun compte, 0 €**.

### Ce qu'il produit

| Format | Sortie | Détails |
| --- | --- | --- |
| **Image** | `.png` | jusqu'à 1600 px de large, 4 formats (carré, portrait 3:4, story 9:16, paysage 16:9) |
| **GIF animé** | `.gif` | 18 à 24 images, boucle infinie, 64 à 256 couleurs, encodeur maison |
| **Vidéo** | `.webm` | 4 s à 30 images/s, `MediaRecorder` sur le canvas (`vp9` → `vp8` → `webm`) |
| **Snap** | — | envoi direct à ses amis depuis le studio |

### Comment il « comprend » un prompt
1. **Détection du style** — 16 moteurs procéduraux : nébuleuse, océan, forêt,
   ville néon, portrait abstrait, pixel art, aquarelle, cristal, ville, désert,
   aurore, marbre, abstrait coloré… Un dictionnaire de mots français associe
   « espace », « vague », « cyberpunk », « aquarelle », etc. au bon moteur.
2. **Couleurs dictées par le prompt** — « violette et dorée » produit réellement
   du violet puis de l'or. La position des mots compte : la première couleur
   devient la teinte principale. Onze familles de couleurs sont reconnues
   (violet, or, turquoise, émeraude, ocre, argent, bonbon…).
3. **Graine reproductible** — le même numéro de graine + le même prompt redonnent
   exactement la même création. Les décors (étoiles, immeubles, arbres) sont
   figés : seule l'animation bouge.

### Sans compte, et même dans un aperçu intégré
- **Studio accessible sans compte** : depuis l'écran de connexion, le bouton
  **« Essayer le Studio IA sans compte »** (ou l'adresse `/?studio=1`) ouvre
  directement le studio. Tout y fonctionne : création, aperçu en direct, PNG,
  GIF et vidéo. Seul l'envoi en snap demande un compte (gratuit).
- **Caméra dans un aperçu intégré** : un aperçu affiché dans un cadre (iframe)
  sans autorisation caméra est **bloqué par le navigateur** — ce n'est pas un
  défaut de Snaap. Dans ce cas, un bandeau **« Caméra bloquée dans cet aperçu »**
  apparaît avec un bouton **« Ouvrir dans un onglet »** : dans un vrai onglet, la
  caméra fonctionne. Le message d'erreur de la caméra explique la même chose, et
  l'import d'image reste disponible partout.
- **Application de bureau** (`Snaap-Setup` / `Snaap-Portable`) : aucune de ces
  limitations, la caméra s'ouvre directement.

### Un prompt qui dessine ce qu'il dit
Le studio ne se contente plus d'un décor : il **détecte les sujets** cités et
les dessine réellement au premier plan.

| Ce que tu écris | Ce qui apparaît |
| --- | --- |
| « un chat » | un chat dessiné, sur un fond de studio dégagé |
| « la lune et des étoiles » | croissant de lune, ciel étoilé |
| « un bateau sur la mer » | océan + voilier |
| « un château dans la forêt » | forêt + château avec tours et drapeaux |
| « un chat sur une montagne avec la lune » | les trois, correctement superposés |

**24 objets** sont reconnus : lune, soleil, étoiles, nuages, avion, oiseaux,
montagnes, arbres, palmiers, château, maison, phare, fleurs, ville, bateau,
poissons, plage, chat, chien, ours, lapin, dragon, cœurs, montgolfière.
Un bandeau sous le prompt affiche en direct **ce que le moteur a compris**
(« Décor : Forêt · Chat · Montagnes · Lune »), et les sujets passent toujours
devant le décor.

### Les relations entre objets, et « Améliorer mon prompt »

Comme les grands assistants, le studio ne se contente pas de compter les objets :
il lit **les mots de liaison** pour savoir où les poser.

| Ce que tu écris | Ce que le moteur en déduit |
| --- | --- |
| « un chat **sur** des montagnes » | le chat est posé **au-dessus** de la crête, réduit de 10 % pour rester crédible |
| « un château **derrière** des arbres » | le château est dessiné **avant** les arbres, qui passent devant lui |
| « un phare **devant** la lune » | le phare est dessiné **après** la lune |
| « des oiseaux **au-dessus de** la mer » | les oiseaux flottent dans le ciel, au-dessus de l'horizon |

Une relation n'est jamais appliquée à l'objet suivant par erreur : c'est
toujours l'objet qui suit le mot de liaison qui est déplacé. Le bandeau
« compris » affiche ces relations (`Chat sur Montagnes`).

Le bouton **« Améliorer mon prompt »**, sous le champ, réécrit une demande
courte en prompt détaillé — style, lumière, couleurs, composition, ambiance —
exactement comme le fait un assistant généraliste, mais **hors ligne**. Le
résultat reste modifiable, et une touche « Annuler » rétablit la saisie
d'origine.

### Le rendu, en direct
- **Aperçu en temps réel** : une boucle `requestAnimationFrame` redessine la scène
  50 à 60 fois par seconde sur un canvas (45–60 i/s mesurés en test).
- **Trois modes** : *flux continu* (respiration de 26 s), *boucle lente* (12 s qui
  revient au point de départ) et *image fixe*.
- **Optimisations** : les styles calculés pixel par pixel (nébuleuse, marbre) sont
  rendus dans un tampon basse résolution puis agrandis — même rendu, 30 fois moins
  de calculs.
- **Économie de batterie** : la boucle est coupée dès qu'on quitte le studio.

### L'encodeur GIF maison (`app/js/gif-encoder.js`)
Aucune bibliothèque : histogramme 5 bits, **coupe médiane** (median cut) pour
construire une palette locale par image, quantification, **compression LZW**,
bloc `NETSCAPE2.0` pour la boucle. Un GIF de 24 images pèse ~850 Ko.

## Des snaps vraiment éphémères — et des reçus de lecture en direct

Deux points sur lesquels Snaap va plus loin que Snapchat.

### 1. La destruction est armée par le serveur, pas par le téléphone

Sur Snapchat, c'est l'application qui efface le snap après la lecture. Si
l'utilisateur ferme l'app, coupe le réseau ou éteint son téléphone au bon
moment, le compte à rebours s'arrête avec elle.

Dans Snaap, la durée d'affichage est **enregistrée par le serveur au moment de
l'ouverture** :

1. l'ami ouvre le snap → `POST /api/snaps/:id/open` ;
2. le serveur calcule une **échéance absolue** (`deadlineBy`) pour cet
   utilisateur, avec une petite marge de 1,2 s pour le trajet réseau, et renvoie
   la durée restante exacte (`remainingMs`) ;
3. le client affiche un **compte à rebours aligné sur cette échéance serveur**
   (badge qui passe en rouge dans les deux dernières secondes) ;
4. **une purge ciblée se déclenche à l'instant exact de l'échéance** (et non au
   prochain nettoyage périodique) : elle supprime **le fichier média du disque**,
   retire le snap de la base et prévient les clients — que l'app soit encore
   ouverte ou non ;
5. la boîte de réception et l'aperçu de discussion **filtrent les snaps
   expirés**, même si personne n'a appelé « fermer » ;
6. l'expéditeur garde une **trace de reçu** (aucun contenu, aucun média) : il
   voit « Lu puis détruit » ou « Détruit sans lecture », et sait que son snap a
   bien existé avant de disparaître — sans jamais pouvoir le récupérer.

Test automatisé : snap de 3 s envoyé à un ami, ouvert par lui, puis **aucun**
appel de fermeture — 5 s plus tard la boîte de réception est vide, le fichier
média n'est **plus sur le disque** (`m_… supprimé`), et l'expéditeur voit le
reçu `{ destroyed: true, opened: 1 }` (`remainingMs = 4200`).

### 2. Un tableau de reçus de lecture pour tous tes snaps

Snapchat n'affiche l'état de lecture qu'**à l'intérieur** d'une conversation.
Snaap ajoute une carte **Reçus de lecture** en haut de l'onglet *Discussions* :

- chaque snap envoyé, avec le destinataire et son état : **« Pas encore ouvert »**
  → **« Ouvert »** → **« Tout lu »** → **« Lu puis détruit »** ;
- un **résumé en tête** (« 2 sur 6 snaps tout lu · 2/6 lectures · 1 détruit »)
  et un bouton pour déplier au-delà des 4 snaps les plus récents ;
- mise à jour **instantanée** : dès que l'ami ouvre, le serveur diffuse un
  événement `snap-opened` et la ligne change, sans recharger la page ;
- une notification discrète « 👀 *Bruno a ouvert ton snap* » ;
- la carte est repliable pour ne pas encombrer la liste des discussions.

## Carte des amis et Bitmoji

### La carte
Onglet **Carte** dans la barre latérale. Le fond est un **planisphère vectoriel
maison** (projection Mercator, côtes adoucies) : aucun serveur de cartes, aucune
requête réseau, aucune clé d'API.

- **Partager sa position** : bouton « Partager ma position » — la position est
  envoyée au serveur local puis visible **uniquement par tes amis**.
- **Suivi en temps réel** : tant que le partage est actif, la position GPS est
  réenvoyée en continu (toutes les ~15 s et à chaque déplacement notable). Tes
  amis **voient ton marqueur bouger sans recharger la page** — vérifié avec deux
  comptes (Lille → Paris chez l'un, marqueur suivi chez l'autre).
- **Statut GPS honnête** : sous la barre d'outils, un badge indique l'état réel
  (« GPS : position exacte », « approximative », « désactivé »). Un simple
  dépassement de délai du GPS ne coupe plus le suivi ; seul un refus explicite
  l'arrête.
- **Chercher une ville** : le champ de recherche place ta position **et zoome sur
  la ville** (vue centrée, zoom 5,2) — utile quand la géolocalisation est bloquée.
- **Durée limitée** : 1, 4, 8 ou 24 heures, puis le partage **expire tout seul**.
- **Mode fantôme** : tu restes sur la carte pour toi, mais tes amis ne te voient plus.
- **Si la géolocalisation est bloquée** (aperçu intégré, refus du navigateur) :
  Snaap le dit clairement et propose deux replis immédiats — **chercher sa ville**
  (« Carvin », « Lille », « Tokyo »…) ou **cliquer sur la carte**.
- **Interaction** : molette pour zoomer, glisser pour déplacer, clic sur un ami
  pour ouvrir sa fiche (position, ancienneté, bouton « Discuter »).

### Le Bitmoji
Profil → **Ton Bitmoji** → *Personnaliser* :

| Réglage | Choix |
| --- | --- |
| Carnation | 6 teintes |
| Cheveux | 12 couleurs |
| Coiffure | court, long, bouclé, chignon, afro, rasé |
| Tenue | 12 couleurs |
| Accessoire | aucun, lunettes, casquette, bonnet, casque, nœud |
| Expression | sourire, clin d'œil, rire, cool, surpris |

Le personnage est **dessiné en SVG** (`app/js/bitmoji.js`), donc net à toutes les
tailles et sans image à télécharger. Il remplace l'emoji dans la barre latérale,
la liste d'amis, les discussions et sur la carte. Un bouton **« Surprends-moi »**
génère un look au hasard, et chaque compte sans Bitmoji reçoit automatiquement un
avatar stable et cohérent.

### Vie privée
- Aucune position n'est envoyée sans action explicite de ta part.
- Le serveur ne renvoie à tes amis que les positions **partagées, non fantômes
  et non expirées**.
- « Arrêter le partage » supprime immédiatement ta position du serveur.
- Le Bitmoji ne contient que des identifiants de couleur et de style validés
  côté serveur : aucun code libre n'est stocké.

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
  js/generative.js    Moteur génératif : 17 styles, palettes, objets, animation
  js/gen-objects.js   24 objets dessinés (chat, montagne, lune, bateau…)
  js/bitmoji.js       Avatar SVG personnalisable (Bitmoji maison)
  js/worldmap.js      Planisphère vectoriel (Mercator, côtes adoucies)
  js/map.js           Vue Carte : partage de position, fantôme, amis
  js/gif-encoder.js   Encodeur GIF maison (median cut + LZW + boucle)
  js/studio.js        Vue Studio IA : aperçu en direct, exports, galerie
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
