# Comptes Snaap entre appareils — guide de mise en route

Ce guide explique comment retrouver **le même compte Snaap** sur un autre téléphone
ou sur Windows, avec les données (amis, snaps, discussions, stories, médias)
synchronisées.

Tout est **gratuit** : le « serveur de comptes » est un dépôt GitHub privé que tu
crées toi-même en deux minutes. Snaap ne dépend d'aucun service payant.

---

## 1. Pourquoi un dépôt GitHub ?

Snaap a besoin d'un endroit en ligne pour :

- vérifier ton mot de passe quand tu te connectes ailleurs ;
- entreposer les données partagées entre tes appareils.

Un dépôt GitHub privé fait très bien ce travail : il est gratuit, il garde un
historique daté de chaque synchronisation, et tu peux en supprimer le contenu à
tout moment.

## 2. Ce qui est stocké (et ce qui ne l'est pas)

| Donnée | Sur le dépôt ? |
| --- | --- |
| Ton nom d'utilisateur | Oui |
| Le **sel** (nombre aléatoire) | Oui |
| Le **vérificateur** PBKDF2 (210 000 tours, SHA-256) | Oui |
| Ton **mot de passe** | **Jamais** |
| Tes snaps, messages, stories | Oui, **chiffrés** (coffre AES-256-GCM) |
| Les clés de déchiffrement | **Jamais** — elles restent sur tes appareils |

Conséquence : même quelqu'un qui aurait accès au dépôt ne peut pas retrouver ton
mot de passe, et ne peut pas lire tes données sans lui.

## 3. Créer le dépôt

1. Va sur <https://github.com/new>.
2. **Repository name** : `snaap-accounts`
3. Coche **Private**.
4. Tu peux cocher « Add a README file » (facultatif).
5. Clique **Create repository**.

Note le nom complet, de la forme `ton-compte/snaap-accounts`.

## 4. Créer le jeton d'accès

Le jeton est le mot de passe d'accès au dépôt, utilisé **uniquement** par Snaap.

1. Va sur <https://github.com/settings/personal-access-tokens/new>
   (jeton « fine-grained », recommandé).
2. **Token name** : `Snaap`
3. **Expiration** : 1 an (ou plus).
4. **Repository access** → **Only select repositories** → choisis `snaap-accounts`.
5. **Permissions** → **Repository permissions** → **Contents** → **Read and write**.
6. **Generate token** puis copie la valeur (`github_pat_…`) : elle ne sera plus
   affichée ensuite.

> Alternative classique : <https://github.com/settings/tokens> (token « classic »)
> avec la seule case `repo`. Moins précis, mais ça fonctionne.

## 5. Configurer le premier appareil

1. Ouvre Snaap et connecte-toi (ou crée ton compte).
2. Ouvre **Réglages** (engrenage en bas sur le téléphone, en haut à gauche sur
   Windows).
3. Déplie **Synchronisation entre appareils**.
4. Renseigne :
   - **Dépôt de comptes** : `ton-compte/snaap-accounts`
   - **Jeton d'accès GitHub** : `github_pat_…`
5. **Enregistrer la configuration**, puis **Créer mon compte en ligne**
   (saisis ton mot de passe Snaap juste au-dessus).
6. **Synchroniser maintenant**.

Le bandeau de la section affiche alors « Connecté à « ton-nom » — compte partagé
entre appareils ».

## 6. Retrouver le compte sur un second appareil

1. Installe Snaap et ouvre **Réglages → Synchronisation entre appareils**.
2. Saisis le **même dépôt** et le **même jeton** (ou un second jeton si tu
   préfères), puis **Enregistrer la configuration**.
3. Saisis ton mot de passe Snaap, puis **Me connecter à mon compte en ligne**.
4. **Synchroniser maintenant** : tes amis, snaps, discussions et stories
   arrivent sur cet appareil, images comprises.

## 7. Ce qui se synchronise, et quand

- La synchronisation est **manuelle** (bouton) : aucun envoi silencieux.
- Règle de fusion : pour chaque élément, **la version la plus récente gagne**.
- Une suppression est mémorisée : un élément supprimé ne « revient » pas depuis
  un autre appareil.
- Les photos déjà synchronisées **ne sont envoyées qu'une fois**.
- Médias : 12 Mo maximum par fichier.
- Les messages et stories de plus de 24 h sont purgés, comme sur un seul appareil.
- Les **mots de passe locaux ne sont jamais échangés** : chaque appareil garde
  son propre secret d'authentification.

## 8. Dépannage

| Message | Cause | Solution |
| --- | --- | --- |
| « La synchronisation… n'est pas configurée » | Le dépôt n'est pas renseigné | Réglages → renseigne le dépôt |
| « Le dépôt de comptes refuse l'accès » | Jeton invalide, expiré, ou mauvais dépôt | Recrée un jeton, vérifie le nom du dépôt |
| « Le dépôt de comptes refuse l'écriture » | Jeton sans droits d'écriture | Permissions → Contents : **Read and write** |
| « Ce nom d'utilisateur est déjà pris » | Un compte en ligne existe déjà | Utilise « Me connecter à mon compte en ligne » |
| « Mot de passe incorrect » | Mot de passe différent de celui de l'autre appareil | Le compte en ligne garde le mot de passe de sa création |
| « Conflit : ce fichier vient d'être modifié » | Deux appareils ont synchronisé en même temps | Relance la synchronisation |

## 9. Sécurité — à savoir

- Le jeton d'accès est stocké dans le navigateur de l'appareil (stockage local de
  Snaap). Sur un appareil partagé, révoque-le depuis GitHub après usage.
- Un jeton peut être révoqué à tout moment : GitHub → Settings → Developer
  settings → Tokens.
- Le dépôt peut être supprimé à tout moment : les comptes en ligne disparaissent,
  mais **les comptes locaux et leurs données restent intacts** sur les appareils.
- Un **nom d'utilisateur est unique** sur un dépôt donné : c'est ce qui permet de
  se retrouver entre appareils.

## 10. Détails techniques (pour les curieux)

- Dérivation : `PBKDF2-HMAC-SHA256`, 210 000 itérations, 32 octets.
- Coffre : `AES-256-GCM`, clé dérivée du mot de passe avec un **sel distinct**.
- Arborescence du dépôt :

```
accounts/<1re lettre du nom>/<nom>.json   → { username, salt, verifier, vault }
boxes/<nom>/state.json                    → état fusionnable (users, snaps, …)
boxes/<nom>/media/<mediaId>.json          → médias, un fichier par média
```

- Aucune donnée sensible n'est écrite dans les journaux du serveur.
