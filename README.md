<p align="center">
  <a href="README.md"><img src="https://img.shields.io/badge/Fran%C3%A7ais-1f7a5c?style=for-the-badge" alt="Français" /></a>
  <a href="README.ar.md"><img src="https://img.shields.io/badge/%D8%A7%D9%84%D8%B9%D8%B1%D8%A8%D9%8A%D8%A9-475569?style=for-the-badge" alt="العربية" /></a>
  <a href="README.en.md"><img src="https://img.shields.io/badge/English-475569?style=for-the-badge" alt="English" /></a>
</p>

<p align="center">
  <img src="docs/assets/logo.svg" alt="Logo XLogo-Next" width="96" height="96" />
</p>

<h1 align="center">XLogo-Next</h1>

<p align="center">
  <strong>Un environnement de programmation Logo moderne, gratuit et hors ligne pour la classe et la maison.</strong>
</p>

<p align="center">
  <a href="https://github.com/Safouane/xlogo-next/releases/latest/download/XLogo-Next-Setup-x64.exe">
    <img src="https://img.shields.io/badge/T%C3%A9l%C3%A9charger_pour_Windows_(64_bits)-1f7a5c?style=for-the-badge&logo=windows&logoColor=white" alt="Télécharger XLogo-Next pour Windows" height="44" />
  </a>
</p>

<p align="center">
  <sub>Windows 10 et Windows 11 (64 bits) &bull; Gratuit et libre &bull; Fonctionne sans Internet &bull; Sans Java &bull; Aucun compte GitHub requis</sub><br />
  <sub><a href="https://github.com/Safouane/xlogo-next/releases/latest">Voir la page de téléchargement (Releases) et les autres fichiers</a></sub>
</p>

---

## Installer XLogo-Next en 4 étapes simples

Vous n'avez **jamais utilisé GitHub** ? Pas besoin de compte ni de toucher au code source :

1. **Téléchargez le logiciel** en cliquant sur le grand bouton vert **Télécharger pour Windows** ci-dessus.
   *(Le fichier `XLogo-Next-Setup-x64.exe` se télécharge directement. Vous n'avez pas besoin de cliquer sur le bouton « Code » de GitHub.)*
2. **Ouvrez le fichier téléchargé** dans votre dossier **Téléchargements** en double-cliquant sur `XLogo-Next-Setup-x64.exe`.
3. **Si Windows affiche un écran bleu d'avertissement**, suivez l'encadré ci-dessous.
4. **Suivez l'assistant d'installation** jusqu'au bout :
   - Sur un ordinateur personnel ou un PC de salle informatique (avec droits administrateur), vous pouvez laisser **Pour tous les utilisateurs**.
   - Si vous n'avez pas le mot de passe administrateur, choisissez **Seulement pour moi**.

Une fois l'installation terminée, ouvrez **XLogo-Next** depuis votre **Bureau** ou le **menu Démarrer**. Au premier lancement, choisissez votre langue (le français est sélectionné par défaut).

> [!NOTE]
> **Windows affiche « Windows a protégé votre ordinateur » (SmartScreen) ?**
>
> C'est normal : XLogo-Next est un projet éducatif gratuit et open source qui ne dispose pas encore d'un certificat de signature payant auprès de Microsoft.
> Pour lancer l'installation :
> 1. Cliquez sur **Informations complémentaires** *(sous le texte de l'avertissement)*.
> 2. Cliquez ensuite sur le bouton **Exécuter quand même**.

---

## Votre premier dessin en 10 secondes

Une fois XLogo-Next ouvert, cliquez dans la **ligne de commande** en bas à droite, tapez cette ligne et appuyez sur **Entrée** :

```logo
repete 4 [avance 100 tournedroite 90]
```

La tortue trace un carré ! Appuyez sur **F1** (ou ouvrez **Aide → Manuel**) pour accéder aux **8 leçons interactives** avec des exemples à lancer en un clic.

---

## Fonctionnalités principales

- **Dessin 2D et 3D** : tortue rapide et fluide, 7 formes de tortue, plusieurs tortues simultanées, grille, axes, mode animation, capture/impression d'image et **visionneuse 3D interactive** (lumières, brouillard, rotation à la souris).
- **Musique et sons intégrés** : synthétiseur MIDI intégré avec 128 instruments (fonctionne entièrement hors ligne) et lecture de fichiers MP3.
- **Éditeur de procédures** (`Alt+E`) : coloration syntaxique, recherche et remplacement, commande principale liée au bouton **Exécuter**, et bouton rouge **STOP** toujours réactif.
- **Manuel intégré en 10 langues** (`F1`) : leçons pas à pas, guide de l'interface et référence complète des commandes avec recherche instantanée.
- **Traducteur de code** (**Outils → Traducteur de code**) : traduit automatiquement un programme Logo d'une langue à une autre.
- **Compatible avec XLogo classique** : ouvre les fichiers `.lgo` d'un double-clic, propose d'importer vos réglages d'ancien XLogo au premier démarrage, et **ne nécessite plus Java**.
- **Conçu pour la classe** : fonctionne 100 % hors ligne, thèmes **Clair**, **Sombre** et **Contraste élevé**, et commandes réseau locales (`ecoutetcp`, `envoietcp`, `executetcp`, `chattcp`).

---

## Langues disponibles

L'interface, les commandes Logo et le manuel intégré sont traduits dans **10 langues** :

| | | | | |
|---|---|---|---|---|
| Français *(par défaut)* | العربية *(Arabe, droite à gauche)* | English *(Anglais)* | Deutsch *(Allemand)* | Español *(Espagnol)* |
| Italiano *(Italien)* | Português *(Brésil)* | Català *(Catalan)* | Ελληνικά *(Grec)* | Magyar *(Hongrois)* |

Vous pouvez changer de langue à tout moment dans **Outils → Préférences**.

---

## Questions fréquentes

- **Faut-il installer Java ?**
  Non. Contrairement à l'ancien XLogo, XLogo-Next fonctionne de manière totalement autonome.
- **Faut-il une connexion Internet pour utiliser XLogo-Next ?**
  Non. Une fois installé, tout fonctionne hors ligne (dessin, 3D, musique, manuel et traduction de code).
- **Mon ordinateur est-il compatible ?**
  XLogo-Next fonctionne sur **Windows 10 et Windows 11 (64 bits)**. Les versions macOS et Linux ne sont pas encore empaquetées.
- **Comment désinstaller XLogo-Next ?**
  Comme n'importe quel logiciel Windows : ouvrez **Paramètres → Applications → Applications installées**, cherchez **XLogo-Next** et cliquez sur **Désinstaller**.

---

## Remerciements et licence

XLogo-Next s'inspire de **XLogo** créé par **Loïc Le Coq** et l'utilise comme cible de compatibilité. XLogo-Next est une réimplémentation indépendante et ne contient aucun code de XLogo.

Distribué sous licence **Apache-2.0**. Voir [LICENSE](LICENSE) et [NOTICE](NOTICE).

---

<details>
<summary><strong>Pour les développeurs (compilation, tests et architecture)</strong></summary>

### Prérequis

- Node.js 24 (voir [.nvmrc](.nvmrc))
- pnpm 12 (`packageManager` défini dans [package.json](package.json))

### Commandes utiles

```bash
pnpm install        # Installer les dépendances
pnpm run check      # Vérifier les en-têtes SPDX, TypeScript et tous les tests unitaires
pnpm run build      # Compiler l'interface et le processus principal Electron
pnpm run start      # Lancer l'application en développement
pnpm run e2e        # Exécuter les tests d'interface Playwright sur l'application compilée
pnpm run dist       # Générer l'installateur Windows dans apps/desktop/release
```

### Structure du dépôt

| Dossier | Rôle |
|---|---|
| `packages/core` | Analyseur, compilateur, machine virtuelle Logo, registre de commandes et erreurs (sans dépendance DOM ni Node). |
| `packages/locales` | Tables de commandes, textes d'interface, manuel compilé et traducteur de code pour les 10 langues. |
| `packages/graphics` | Surface partagée (`SharedArrayBuffer`), tracé 2D, géométrie 3D et gestion des tortues. |
| `packages/sound` | Synthétiseur MIDI intégré (`spessasynth_lib` + SoundFont MuseScore General), sortie MIDI matérielle et lecture MP3. |
| `packages/host-api` | Interface typée et validation entre le moteur/l'interface et le processus principal Electron. |
| `packages/ui` | Interface renderer : aire de dessin, worker moteur, éditeur CodeMirror, visionneuse Three.js 3D, manuel, préférences et fenêtre de discussion. |
| `apps/desktop` | Processus principal Electron, preload sécurisé, protocole `app://`, empaquetage NSIS et ligne de commande. |
| `docs` | Manuel source, traductions et notes techniques (voir [docs/windows-support.md](docs/windows-support.md)). |
| `tools` | Scripts de vérification SPDX et génération du manuel. |
| `test-data` | Programmes Logo de test et données de référence de compatibilité. |

### Publier une nouvelle version

Le workflow [.github/workflows/release.yml](.github/workflows/release.yml) compile, teste et publie automatiquement l'installateur Windows sur GitHub Releases lorsqu'un tag `v*` est poussé (par exemple `git tag v0.3.15 && git push origin v0.3.15`), ou manuellement depuis l'onglet **Actions → Release**.

</details>
