# 06: `deletions` déclare

**What to build:** Le canal des tombstones n'a plus de souscription propre :
il déclare le topic `deletions` au superviseur, et son handler — miroir puis
purge de la cible — reste le même. La durée de vie de session remplace son
handle et son compteur de génération.

**Blocked by:** 05.

**Status:** ready-for-agent

- [ ] Une tombstone reçue en direct est mirroirée puis purge sa cible, par le
      superviseur.
- [ ] Le garde anti-rejeu et le plafond de tentatives par cible sont
      conservés.
- [ ] La suppression d'une tombstone par le cron serveur nettoie le miroir
      local sans toucher la cible.
- [ ] Le reset de session retire la déclaration ; une livraison tardive ne
      touche ni le miroir ni une cible de la nouvelle identité.
- [ ] Le drain local (boot, revalidation) est inchangé.
- [ ] Aucun handle ni compteur de génération propre au canal ne subsiste.
