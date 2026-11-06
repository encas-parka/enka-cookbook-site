# 05: Une collection déclare (sortie de marche 1)

**What to build:** Les collections synchronisées cessent d'appeler
`subscribe` : elles déclarent au superviseur, et c'est l'adaptateur qui parle
au SDK. L'idempotence de scope et le handler d'application des records ne
changent pas de comportement. C'est la sortie de la marche 1 de la spec : un
wipe global suivi d'une réconciliation restaure toutes les déclarations, une
livraison arrive, le badge est serein.

**Blocked by:** 01, 04.

**Status:** done

- [x] Aucune collection synchronisée n'appelle plus la souscription du
      transport ; chacune déclare sa cible et son handler.
- [x] L'idempotence de scope est préservée : deux ouvertures du même couple
      topic + filtre + query donnent une seule déclaration, un scope différent
      en donne une seconde.
- [x] Le handler d'application des records est inchangé, tombstones
      intercalées et garde de génération comprises.
- [x] Le démontage de session retire les déclarations du transport ; aucune
      livraison tardive n'écrit dans le cache d'une identité close.
- [!] Scénario de sortie : wipe global → `reconcile()` → toutes les
      déclarations accusées, un événement réel arrive une seule fois, badge
      serein. — **Partiel assumé** : le wipe, la réconciliation, l'accusé et
      la livraison unique sont prouvés ainsi que la vivacité du **participant**
      de collection (`isLive()`). Le verdict **global** app (orchestrateur →
      `presence.recordRealtime`) n'est atteignable qu'au ticket 09.
- [x] La vivacité lue par la présence vient du superviseur, plus de la map
      SDK.
- [x] La récupération sur `403` observé reste verte, et le ré-armement après
      rejet ne crée pas un second listener.
