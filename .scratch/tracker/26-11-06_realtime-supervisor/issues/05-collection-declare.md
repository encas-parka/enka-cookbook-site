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
- [x] Scénario de sortie : wipe global → `reconcile()` → toutes les
      déclarations accusées, un événement réel arrive une seule fois, badge
      serein. — `realtime-session-scenario.test.ts` : après wipe, chaque topic
      de données porte exactement un écouteur, un seul `put` Dexie pour un
      événement, et le resync complet lit `live` → `onStatus("connected")`.
      Le verdict global (ticket 09) est désormais atteignable et prouvé.
- [x] La vivacité lue par la présence vient du superviseur, plus de la map
      SDK.
- [x] La récupération sur `403` observé reste verte, et le ré-armement après
      rejet ne crée pas un second listener.
