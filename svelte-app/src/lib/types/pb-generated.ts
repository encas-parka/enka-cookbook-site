/**
* This file was @generated using pocketbase-typegen
*/

import type PocketBase from 'pocketbase'
import type { RecordService } from 'pocketbase'

export const Collections = {
	Authorigins: "_authOrigins",
	Externalauths: "_externalAuths",
	Mfas: "_mfas",
	Otps: "_otps",
	Superusers: "_superusers",
	Categories: "categories",
	Deletions: "deletions",
	EventMateriel: "event_materiel",
	EventTodos: "event_todos",
	Events: "events",
	IngredientNutrition: "ingredient_nutrition",
	IngredientPrices: "ingredient_prices",
	Ingredients: "ingredients",
	Locks: "locks",
	Mailings: "mailings",
	Materiel: "materiel",
	MaterielCatalog: "materiel_catalog",
	MaterielLoan: "materiel_loan",
	Products: "products",
	Purchases: "purchases",
	RecipeReviews: "recipe_reviews",
	RecipeRevisions: "recipe_revisions",
	RecipeStats: "recipe_stats",
	Recipes: "recipes",
	ShareLinks: "share_links",
	TeamBorrowerSettings: "team_borrower_settings",
	TeamBorrowers: "team_borrowers",
	TeamContactRequests: "team_contact_requests",
	TeamPages: "team_pages",
	Teamdocs: "teamdocs",
	Teams: "teams",
	Users: "users",
} as const
export type Collections = typeof Collections[keyof typeof Collections]

// Alias types for improved usability
export type IsoDateString = string
export type IsoAutoDateString = string & { readonly autodate: unique symbol }
export type RecordIdString = string
export type FileNameString = string & { readonly filename: unique symbol }
export type HTMLString = string

type ExpandType<T> = unknown extends T
	? T extends unknown
		? { expand?: unknown }
		: { expand: T }
	: { expand: T }

// System fields
export type BaseSystemFields<T = unknown> = {
	id: RecordIdString
	collectionId: string
	collectionName: Collections
} & ExpandType<T>

export type AuthSystemFields<T = unknown> = {
	email: string
	emailVisibility: boolean
	username: string
	verified: boolean
} & BaseSystemFields<T>

// Record types for each collection

export type AuthoriginsRecord = {
	collectionRef: string
	created: IsoAutoDateString
	fingerprint: string
	id: string
	recordRef: string
	updated: IsoAutoDateString
}

export type ExternalauthsRecord = {
	collectionRef: string
	created: IsoAutoDateString
	id: string
	provider: string
	providerId: string
	recordRef: string
	updated: IsoAutoDateString
}

export type MfasRecord = {
	collectionRef: string
	created: IsoAutoDateString
	id: string
	method: string
	recordRef: string
	updated: IsoAutoDateString
}

export type OtpsRecord = {
	collectionRef: string
	created: IsoAutoDateString
	id: string
	password: string
	recordRef: string
	sentTo?: string
	updated: IsoAutoDateString
}

export type SuperusersRecord = {
	created: IsoAutoDateString
	email: string
	emailVisibility?: boolean
	id: string
	password: string
	tokenKey: string
	updated: IsoAutoDateString
	verified?: boolean
}

export const CategoriesTypeOptions = {
	"category": "category",
	"equipment_tag": "equipment_tag",
} as const
export type CategoriesTypeOptions = typeof CategoriesTypeOptions[keyof typeof CategoriesTypeOptions]
export type CategoriesRecord = {
	created: IsoAutoDateString
	id: string
	name: string
	type: CategoriesTypeOptions
	updated: IsoAutoDateString
}

export type DeletionsRecord = {
	created: IsoAutoDateString
	event?: RecordIdString
	id: string
	publicData?: boolean
	targetCollection: string
	targetId: string
	teams?: RecordIdString[]
	updated: IsoAutoDateString
	users?: RecordIdString[]
}

export const EventMaterielTypeOptions = {
	"electronic": "electronic",
	"manual": "manual",
	"other": "other",
	"tools": "tools",
	"dish": "dish",
	"gaz": "gaz",
	"cooking": "cooking",
	"hygiene": "hygiene",
} as const
export type EventMaterielTypeOptions = typeof EventMaterielTypeOptions[keyof typeof EventMaterielTypeOptions]

export const EventMaterielStatusOptions = {
	"to_find": "to_find",
	"to_check": "to_check",
	"confirmed": "confirmed",
} as const
export type EventMaterielStatusOptions = typeof EventMaterielStatusOptions[keyof typeof EventMaterielStatusOptions]
export type EventMaterielRecord<Tspecs = unknown> = {
	/** Slug catalogue (materiel_catalog.slug) resolu a la creation depuis le nom exact ; vide hors catalogue. */
	catalogRef?: string
	created: IsoAutoDateString
	createdBy?: RecordIdString
	deleted?: boolean
	eventId: RecordIdString
	fromTeamName?: string
	groupId?: string
	id: string
	loanId?: string
	name?: string
	notes?: string
	quantity?: number
	sourceMaterielId?: string
	specs?: null | Tspecs
	status?: EventMaterielStatusOptions
	type?: EventMaterielTypeOptions
	updated: IsoAutoDateString
	where?: string
	who?: string
}

export const EventTodosPriorityOptions = {
	"low": "low",
	"medium": "medium",
	"high": "high",
} as const
export type EventTodosPriorityOptions = typeof EventTodosPriorityOptions[keyof typeof EventTodosPriorityOptions]

export const EventTodosStatusOptions = {
	"todo": "todo",
	"done": "done",
	"waiting": "waiting",
	"canceled": "canceled",
	"inprogress": "inprogress",
} as const
export type EventTodosStatusOptions = typeof EventTodosStatusOptions[keyof typeof EventTodosStatusOptions]

export const EventTodosTaskOnOptions = {
	"beforeEvent": "beforeEvent",
	"onEvent": "onEvent",
	"afterEvent": "afterEvent",
} as const
export type EventTodosTaskOnOptions = typeof EventTodosTaskOnOptions[keyof typeof EventTodosTaskOnOptions]
export type EventTodosRecord = {
	assignedTo?: RecordIdString[]
	created: IsoAutoDateString
	dueDate?: IsoDateString
	eventId: RecordIdString
	id: string
	locked?: boolean
	priority?: EventTodosPriorityOptions
	requiredPeopleNb?: number
	status?: EventTodosStatusOptions
	task: string
	taskDescription?: string
	taskOn?: EventTodosTaskOnOptions
	updated: IsoAutoDateString
}

export const EventsStatusOptions = {
	"archive": "archive",
	"proposition": "proposition",
	"confirmed": "confirmed",
	"canceled": "canceled",
} as const
export type EventsStatusOptions = typeof EventsStatusOptions[keyof typeof EventsStatusOptions]
export type EventsRecord<Tcontributors = unknown, Tdate = unknown, Tmeals = unknown, TpublicTeams = unknown, Ttodos = unknown> = {
	contributors?: null | Tcontributors
	created: IsoAutoDateString
	createdBy?: RecordIdString
	date?: null | Tdate
	dateEnd?: IsoDateString
	dateStart?: IsoDateString
	description?: string
	guestUsers?: RecordIdString[]
	id: string
	/** Afficher l'evenement sur les pages publiques des equipes (opt-in). */
	listedPublicly?: boolean
	location?: string
	meals?: null | Tmeals
	minContrib?: number
	name: string
	/** Date de fin publique optionnelle (posterieure ou egale au debut). */
	publicDateEnd?: IsoDateString
	/** Date de debut publique : requise pour afficher l'evenement publiquement. */
	publicDateStart?: IsoDateString
	/** Description publique (jamais de repli sur la description interne). */
	publicDescription?: string
	/** Lieu public du service (distinct du lieu interne). */
	publicLocation?: string
	/** Equipes dont la page publique affiche l'evenement : snapshot [{ id, name }], nom force serveur. */
	publicTeams?: null | TpublicTeams
	status?: EventsStatusOptions
	teams?: RecordIdString[]
	todos?: null | Ttodos
	updated: IsoAutoDateString
}

export const IngredientNutritionSourceOptions = {
	"ciqual": "ciqual",
	"off": "off",
	"label": "label",
	"manual": "manual",
} as const
export type IngredientNutritionSourceOptions = typeof IngredientNutritionSourceOptions[keyof typeof IngredientNutritionSourceOptions]

export const IngredientNutritionConfidenceOptions = {
	"A": "A",
	"B": "B",
	"C": "C",
} as const
export type IngredientNutritionConfidenceOptions = typeof IngredientNutritionConfidenceOptions[keyof typeof IngredientNutritionConfidenceOptions]
export type IngredientNutritionRecord<Tvalues = unknown> = {
	confidence: IngredientNutritionConfidenceOptions
	created: IsoAutoDateString
	id: string
	ref: string
	source: IngredientNutritionSourceOptions
	updated: IsoAutoDateString
	values: null | Tvalues
}

export const IngredientPricesQualityOptions = {
	"conventional": "conventional",
	"organic": "organic",
} as const
export type IngredientPricesQualityOptions = typeof IngredientPricesQualityOptions[keyof typeof IngredientPricesQualityOptions]

export const IngredientPricesPricePerOptions = {
	"kg": "kg",
	"l": "l",
	"unit": "unit",
} as const
export type IngredientPricesPricePerOptions = typeof IngredientPricesPricePerOptions[keyof typeof IngredientPricesPricePerOptions]

export const IngredientPricesConfidenceOptions = {
	"A": "A",
	"B": "B",
	"C": "C",
	"D": "D",
} as const
export type IngredientPricesConfidenceOptions = typeof IngredientPricesConfidenceOptions[keyof typeof IngredientPricesConfidenceOptions]
export type IngredientPricesRecord = {
	computedAt: string
	confidence: IngredientPricesConfidenceOptions
	country: string
	created: IsoAutoDateString
	currency: string
	id: string
	median: number
	p10: number
	p90: number
	periodFrom: string
	periodTo: string
	pricePer: IngredientPricesPricePerOptions
	productCount?: number
	protocolVersion: string
	quality: IngredientPricesQualityOptions
	ref: string
	sampleCount: number
	snapshotDate: string
	source: string
	sourceRef: string
	storeCount: number
	updated: IsoAutoDateString
}

export const IngredientsTypeOptions = {
	"legumes": "legumes",
	"sec": "sec",
	"epices": "epices",
	"lof": "lof",
	"autres": "autres",
	"sucres": "sucres",
	"animaux": "animaux",
	"frais": "frais",
	"non-alimentaire": "non-alimentaire",
} as const
export type IngredientsTypeOptions = typeof IngredientsTypeOptions[keyof typeof IngredientsTypeOptions]
export type IngredientsRecord<Tallergens = unknown, Tsaisons = unknown> = {
	allergens?: null | Tallergens
	created: IsoAutoDateString
	id: string
	name: string
	pF?: boolean
	pS?: boolean
	ref: string
	saisons?: null | Tsaisons
	type: IngredientsTypeOptions
	updated: IsoAutoDateString
}

export type LocksRecord = {
	collection?: string
	created: IsoAutoDateString
	expiresAt?: IsoDateString
	id: string
	recordId?: string
	updated: IsoAutoDateString
	userId?: RecordIdString
	userName?: string
}

export const MailingsAudienceOptions = {
	"all": "all",
	"groups": "groups",
} as const
export type MailingsAudienceOptions = typeof MailingsAudienceOptions[keyof typeof MailingsAudienceOptions]

export const MailingsGroupsOptions = {
	"vip": "vip",
	"donnator": "donnator",
} as const
export type MailingsGroupsOptions = typeof MailingsGroupsOptions[keyof typeof MailingsGroupsOptions]

export const MailingsStatusOptions = {
	"draft": "draft",
	"sending": "sending",
	"sent": "sent",
	"failed": "failed",
} as const
export type MailingsStatusOptions = typeof MailingsStatusOptions[keyof typeof MailingsStatusOptions]
export type MailingsRecord<TaudienceSnapshot = unknown, Tresults = unknown> = {
	/** all = tous les comptes avec email ; groups = union des groupes ci-dessous. */
	audience: MailingsAudienceOptions
	/** Destinataires résolus au moment de l'envoi (userId, email). Photo figée ; la règle reste audience/groups. */
	audienceSnapshot?: null | TaudienceSnapshot
	bodyHtml: HTMLString
	/** Nombre de transitions d'envoi traitées : 1 + nombre de rejeux. */
	dispatchCount?: number
	/** Verrou d'envoi, pas un état : true = transition déjà traitée. Le remettre à false avec status = sending pour rejouer. */
	dispatched?: boolean
	/** Groupes ciblés (référentiel users.groupes), dédoublonnés par email. Requis si audience = groups. */
	groups?: MailingsGroupsOptions[]
	id: string
	/** Agrégat des erreurs d'expédition remontées par le serveur SMTP (vide si tout est accepté). */
	lastError?: string
	/** Issue par destinataire selon le serveur SMTP : ok = accepté par le relais, pas remis. Source du rejeu. */
	results?: null | Tresults
	/** Horodatage du dernier envoi, mis à jour à chaque rejeu. */
	sentAt?: IsoDateString
	/** Passer à sending pour envoyer. failed → sending avec dispatched = false pour rejouer les échecs. */
	status: MailingsStatusOptions
	subject: string
}

export const MaterielTypeOptions = {
	"electronic": "electronic",
	"manual": "manual",
	"other": "other",
	"tools": "tools",
	"dish": "dish",
	"gaz": "gaz",
	"cooking": "cooking",
	"hygiene": "hygiene",
} as const
export type MaterielTypeOptions = typeof MaterielTypeOptions[keyof typeof MaterielTypeOptions]
export type MaterielRecord = {
	/** Slug catalogue (materiel_catalog.slug) resolu a la creation depuis le nom exact ; vide hors catalogue. */
	catalogRef?: string
	created: IsoAutoDateString
	createdBy?: RecordIdString
	deleted?: boolean
	description?: string
	id: string
	isStorage?: boolean
	location?: string
	name: string
	ownerUser?: RecordIdString
	quantity?: number
	repairQuantity?: number
	shareableWith?: RecordIdString[]
	storeIn?: RecordIdString
	teamId?: RecordIdString
	type?: MaterielTypeOptions
	updated: IsoAutoDateString
}

export const MaterielCatalogTypeOptions = {
	"electronic": "electronic",
	"manual": "manual",
	"other": "other",
	"tools": "tools",
	"dish": "dish",
	"cooking": "cooking",
	"gaz": "gaz",
	"hygiene": "hygiene",
} as const
export type MaterielCatalogTypeOptions = typeof MaterielCatalogTypeOptions[keyof typeof MaterielCatalogTypeOptions]
export type MaterielCatalogRecord<Taliases = unknown> = {
	/** Ponts de recherche du main seulement (tableau de chaines). Jamais utilises pour un rapprochement besoin-stock. */
	aliases?: null | Taliases
	id: string
	/** Nom riche affiche du materiel (famille d'abord). */
	name: string
	/** Entree main de cette variante (profondeur 1). Vide = main ou standalone. */
	ref?: RecordIdString
	/** Identifiant stable de l'entree catalogue (cle metier). Le renommage d'une entree ne change jamais le slug. */
	slug: string
	/** Type nominal de l'entree. Pour un main cross-type, le type utile est celui de la variante choisie, jamais celui du main. */
	type: MaterielCatalogTypeOptions
}

export const MaterielLoanStatusOptions = {
	"asked": "asked",
	"accepted": "accepted",
	"refused": "refused",
	"canceled": "canceled",
	"returned": "returned",
	"completed": "completed",
	"archived": "archived",
} as const
export type MaterielLoanStatusOptions = typeof MaterielLoanStatusOptions[keyof typeof MaterielLoanStatusOptions]
export type MaterielLoanRecord<Tmateriels = unknown, Tmodifications = unknown> = {
	borrowerUser?: RecordIdString
	completedAt?: IsoDateString
	completedById?: RecordIdString
	completedByName?: string
	created: IsoAutoDateString
	createdBy?: RecordIdString
	endDate?: IsoDateString
	eventId?: RecordIdString
	eventName?: string
	expectedReturnDate?: IsoDateString
	id: string
	materiels?: null | Tmateriels
	modifications?: null | Tmodifications
	notes?: string
	ownerId?: RecordIdString
	ownerName?: string
	responsibleId?: RecordIdString
	responsibleName?: string
	returnNotes?: string
	returnedAt?: IsoDateString
	startDate?: IsoDateString
	status?: MaterielLoanStatusOptions
	updated: IsoAutoDateString
}

export type ProductsRecord<TmergedFrom = unknown, TpreviousNames = unknown, Tspecs = unknown, TstockReel = unknown, Tstore = unknown, TtotalNeededOverride = unknown, Twho = unknown> = {
	created: IsoAutoDateString
	deleted?: boolean
	eventId: RecordIdString
	id: string
	ingredientRef?: string
	isMerged?: boolean
	isSynced?: boolean
	mergeDate?: IsoDateString
	mergeReason?: string
	mergedFrom?: null | TmergedFrom
	mergedInto?: RecordIdString
	pF?: boolean
	pS?: boolean
	previousNames?: null | TpreviousNames
	productName: string
	productType?: string
	specs?: null | Tspecs
	status?: string
	stockReel?: null | TstockReel
	store?: null | Tstore
	totalNeededOverride?: null | TtotalNeededOverride
	updated: IsoAutoDateString
	updatedBy?: RecordIdString
	who?: null | Twho
}

export type PurchasesRecord<Tstore = unknown> = {
	created: IsoAutoDateString
	createdBy?: RecordIdString
	deleted?: boolean
	deliveryDate?: IsoDateString
	eventId: RecordIdString
	id: string
	invoiceId?: string
	invoiceTotal?: number
	notes?: string
	orderDate?: IsoDateString
	price?: number
	products?: RecordIdString[]
	quantity: number
	status?: string
	store?: null | Tstore
	unit: string
	updated: IsoAutoDateString
	who?: string
}

export type RecipeReviewsRecord = {
	authorName?: string
	comment?: string
	created: IsoAutoDateString
	createdBy?: RecordIdString
	id: string
	rating?: number
	recipe: RecordIdString
	updated: IsoAutoDateString
}

export type RecipeRevisionsRecord<Tsnapshot = unknown> = {
	created: IsoAutoDateString
	id: string
	recipeId: RecordIdString
	snapshot: null | Tsnapshot
	userId?: RecordIdString
}

export type RecipeStatsRecord = {
	created: IsoAutoDateString
	id: string
	ratingCount?: number
	ratingSum?: number
	recipe: RecordIdString
	reviewCount?: number
	updated: IsoAutoDateString
}

export const RecipesTypeROptions = {
	"entree": "entree",
	"plat": "plat",
	"dessert": "dessert",
	"autre": "autre",
} as const
export type RecipesTypeROptions = typeof RecipesTypeROptions[keyof typeof RecipesTypeROptions]

export const RecipesStatusOptions = {
	"public": "public",
	"private": "private",
	"deleted": "deleted",
} as const
export type RecipesStatusOptions = typeof RecipesStatusOptions[keyof typeof RecipesStatusOptions]

export const RecipesForkReasonOptions = {
	"corriger": "corriger",
	"adapter": "adapter",
} as const
export type RecipesForkReasonOptions = typeof RecipesForkReasonOptions[keyof typeof RecipesForkReasonOptions]

export const RecipesForkSubReasonsOptions = {
	"economique": "economique",
	"simple": "simple",
	"gourmande": "gourmande",
	"quantites": "quantites",
	"temps": "temps",
	"etape": "etape",
	"autre": "autre",
} as const
export type RecipesForkSubReasonsOptions = typeof RecipesForkSubReasonsOptions[keyof typeof RecipesForkSubReasonsOptions]
export type RecipesRecord<Tastuces = unknown, Tcategories = unknown, Tingredients = unknown, Tmateriel = unknown, TprepAlt = unknown, Tregime = unknown, Tsaison = unknown, Tteams = unknown> = {
	astuces?: null | Tastuces
	auteur?: string
	categories?: null | Tcategories
	check?: boolean
	created: IsoAutoDateString
	createdBy?: RecordIdString
	cuisson?: boolean
	description?: string
	draft?: boolean
	eventIds?: RecordIdString[]
	forkReason?: RecipesForkReasonOptions
	forkSubReasons?: RecipesForkSubReasonsOptions[]
	id: string
	ingredients?: null | Tingredients
	lockedBy?: string
	materiel?: null | Tmateriel
	permissionWrite?: RecordIdString[]
	plate?: number
	prepAlt?: null | TprepAlt
	preparation24h?: string
	preparation?: string
	publishedAt?: IsoDateString
	quantite_desc?: string
	regime?: null | Tregime
	region?: string
	rootRecipeId?: RecordIdString
	saison?: null | Tsaison
	serveHot?: boolean
	status?: RecipesStatusOptions
	teams?: null | Tteams
	title: string
	typeR?: RecipesTypeROptions
	updated: IsoAutoDateString
	versionLabel?: string
}

export type ShareLinksRecord = {
	access_level?: string
	created: IsoAutoDateString
	createdBy?: RecordIdString
	expiresAt?: IsoDateString
	id: string
	isActive?: boolean
	link_type?: string
	maxUses?: number
	target_id?: string
	token?: string
	updated: IsoAutoDateString
	useCount?: number
}

export type TeamBorrowerSettingsRecord = {
	/** Autorise l'emprunteur a declarer un retour (defaut faux). */
	allowBorrowerReturn?: boolean
	created: IsoAutoDateString
	id: string
	/** Lien emprunteur actif (absent de la ligne = defaut effectif faux). */
	linkEnabled?: boolean
	/** Date de la derniere rotation du jeton. */
	rotatedAt?: IsoDateString
	/** Equipe proprietaire des reglages (une ligne au plus par equipe). */
	team: RecordIdString
	/** Jeton URL-safe du lien emprunteur (genere cote serveur, unique). */
	token: string
	updated: IsoAutoDateString
}

export const TeamBorrowersStatusOptions = {
	"active": "active",
	"revoked": "revoked",
} as const
export type TeamBorrowersStatusOptions = typeof TeamBorrowersStatusOptions[keyof typeof TeamBorrowersStatusOptions]

export const TeamBorrowersSourceOptions = {
	"link": "link",
	"invitation": "invitation",
} as const
export type TeamBorrowersSourceOptions = typeof TeamBorrowersSourceOptions[keyof typeof TeamBorrowersSourceOptions]
export type TeamBorrowersRecord = {
	created: IsoAutoDateString
	id: string
	/** Responsable auteur de l'invitation (nullifie a la suppression du compte). */
	invitedBy?: RecordIdString
	/** Date de la revocation (absente tant que la ligne est active). */
	revokedAt?: IsoDateString
	/** Responsable auteur de la revocation (nullifie a la suppression du compte). */
	revokedBy?: RecordIdString
	/** Origine de l'acces : lien emprunteur ou invitation d'un responsable. */
	source: TeamBorrowersSourceOptions
	/** Statut de la ligne : active ou revoked (historique conserve). */
	status: TeamBorrowersStatusOptions
	/** Equipe qui accorde le droit d'emprunt. */
	team: RecordIdString
	updated: IsoAutoDateString
	/** Compte emprunteur (jamais membre actuel de l'equipe). */
	user: RecordIdString
}

export const TeamContactRequestsStatusOptions = {
	"new": "new",
	"read": "read",
	"answered": "answered",
	"archived": "archived",
} as const
export type TeamContactRequestsStatusOptions = typeof TeamContactRequestsStatusOptions[keyof typeof TeamContactRequestsStatusOptions]

export const TeamContactRequestsRequestTypeOptions = {
	"event": "event",
	"other": "other",
} as const
export type TeamContactRequestsRequestTypeOptions = typeof TeamContactRequestsRequestTypeOptions[keyof typeof TeamContactRequestsRequestTypeOptions]
export type TeamContactRequestsRecord<Tmessages = unknown> = {
	created: IsoAutoDateString
	/** Nombre de couverts prevus (entier, 0 ou absent = non renseigne). */
	eventCovers?: number
	/** Date de l'evenement propose (requise pour une proposition d'evenement, vide sinon). */
	eventDate?: IsoDateString
	/** Lieu de l'evenement propose (optionnel, max 200). */
	eventLocation?: string
	id: string
	/** Message du visiteur (texte simple). */
	message: string
	/** Messages du fil append-only { at, author, byName, body, emailOk } ; pose a [] a la creation. */
	messages?: null | Tmessages
	/** Jeton du lien de conversation envoye au visiteur (aleatoire serveur, jamais expose par l API). */
	replyToken?: string
	/** Type de demande : event (proposition d'evenement) ou other (autre demande, defaut effectif si absent). */
	requestType?: TeamContactRequestsRequestTypeOptions
	/** Adresse email du visiteur (reponse par email ; borne 254 en validation de route). */
	senderEmail: string
	/** Nom du visiteur (nettoye et borne par la route publique). */
	senderName: string
	/** Statut de la demande : new a la reception, answered par la route de reponse, archived par un membre. */
	status: TeamContactRequestsStatusOptions
	/** Objet du message du visiteur (formulaire public, max 150). */
	subject?: string
	/** Equipe destinataire de la demande de contact. */
	team: RecordIdString
	updated: IsoAutoDateString
}

export const TeamPagesRegionOptions = {
	"auvergne-rhone-alpes": "auvergne-rhone-alpes",
	"bourgogne-franche-comte": "bourgogne-franche-comte",
	"bretagne": "bretagne",
	"centre-val-de-loire": "centre-val-de-loire",
	"corse": "corse",
	"grand-est": "grand-est",
	"hauts-de-france": "hauts-de-france",
	"ile-de-france": "ile-de-france",
	"normandie": "normandie",
	"nouvelle-aquitaine": "nouvelle-aquitaine",
	"occitanie": "occitanie",
	"pays-de-la-loire": "pays-de-la-loire",
	"provence-alpes-cote-d-azur": "provence-alpes-cote-d-azur",
	"guadeloupe": "guadeloupe",
	"guyane": "guyane",
	"martinique": "martinique",
	"mayotte": "mayotte",
	"la-reunion": "la-reunion",
} as const
export type TeamPagesRegionOptions = typeof TeamPagesRegionOptions[keyof typeof TeamPagesRegionOptions]
export type TeamPagesRecord = {
	/** Annonces publiques multi-ligne (section Annonces de la page, juste apres A propos). */
	annonces?: string
	/** Banniere en bande 3:1 (jpeg/png/webp, 2 Mo max). */
	banner?: FileNameString
	/** Presentation publique en texte simple (paragraphes sur lignes vides). */
	body?: string
	/** Ville publique affichee sur la page et dans l'annuaire. */
	city?: string
	/** Adresse de reponse de l'equipe : jamais affichee sur la page publique. */
	contactEmail?: string
	/** Formulaire de contact actif sur la page publiee (defaut vrai a la creation). */
	contactFormEnabled?: boolean
	/** Introduction du formulaire de contact (300 max, vide -> defaut). */
	contactFormIntro?: string
	created: IsoAutoDateString
	/** Libelle du departement tel que saisi (ex. Gironde) ; texte libre, aucune liste serveur. */
	department?: string
	/** Majuscules sur les h1/h2 (defaut faux). */
	headingCapitalize?: boolean
	/** Taille des titres h1/h2 : compact | normal | large (defaut normal). */
	headingSize?: string
	/** Soulignement des h1/h2 (defaut vrai). */
	headingUnderline?: boolean
	id: string
	/** Logo de l'equipe (jpeg/png/webp, 2 Mo max). */
	logo?: FileNameString
	/** Nom public affiche sur la page et dans l'annuaire ; requis pour publier. */
	name?: string
	/** Afficher le bloc des prochaines cantines publiees sur la page (defaut vrai). */
	publicEventsEnabled?: boolean
	/** Bascule de publication : seul un record publie est servi au public. */
	published?: boolean
	/** Region francaise (slug), facultative ; sert au filtre par region de l'annuaire. */
	region?: TeamPagesRegionOptions
	/** Recevoir les reponses des visiteurs par email a contactEmail (defaut faux : lien vers la page de conversation). */
	replyViaContactEmail?: boolean
	/** Titre de la section A propos (40 max, vide -> defaut). */
	sectionAboutTitle?: string
	/** Titre de la section Annonces (40 max, vide -> defaut). */
	sectionAnnoncesTitle?: string
	/** Titre de la section Nos prochaines cantines (40 max, vide -> defaut). */
	sectionCantinesTitle?: string
	/** Titre de la section Nous contacter (40 max, vide -> defaut). */
	sectionContactTitle?: string
	/** Slug public de la page, genere cote serveur a la creation et immuable ensuite. */
	slug: string
	/** Votre cantine, en quelques mots ; resume public (meta description et carte d'annuaire) */
	summary?: string
	/** Equipe proprietaire de la page (une page au plus par equipe). */
	team: RecordIdString
	/** Slug de theme de couleur (enka, ocean, foret, ambre, aubergine, corail, ardoise, nuit, cave) ; vide ou inconnu -> Enka. */
	theme?: string
	updated: IsoAutoDateString
}

export type TeamdocsRecord<Ttags = unknown> = {
	content?: string
	created: IsoAutoDateString
	eventId?: RecordIdString
	id: string
	status?: string
	tags?: null | Ttags
	teamId?: RecordIdString
	title?: string
	updated: IsoAutoDateString
}

export type TeamsRecord = {
	created: IsoAutoDateString
	description?: string
	id: string
	isPublic?: boolean
	members?: RecordIdString[]
	name: string
	owners?: RecordIdString[]
	updated: IsoAutoDateString
}

export const UsersGroupesOptions = {
	"vip": "vip",
	"donnator": "donnator",
} as const
export type UsersGroupesOptions = typeof UsersGroupesOptions[keyof typeof UsersGroupesOptions]
export type UsersRecord = {
	avatar?: FileNameString
	created: IsoAutoDateString
	email: string
	emailVisibility?: boolean
	favorites?: RecordIdString[]
	/** Audience des campagnes : groupes de ce compte. Masqué : seul le superuser le lit, l'écrit et filtre dessus. */
	groupes?: UsersGroupesOptions[]
	id: string
	/** Exclut ce compte de toutes les campagnes. Réglé par l'utilisateur dans « Mon compte ». */
	mailingOptOut?: boolean
	name?: string
	notifyContactRequests?: boolean
	notifyRecipeReviews?: boolean
	password: string
	passwordResetRequired?: boolean
	recipeReviewsNotifiedAt?: IsoDateString
	tokenKey: string
	updated: IsoAutoDateString
	verified?: boolean
}

// Response types include system fields and match responses from the PocketBase API
export type AuthoriginsResponse<Texpand = unknown> = Required<AuthoriginsRecord> & BaseSystemFields<Texpand>
export type ExternalauthsResponse<Texpand = unknown> = Required<ExternalauthsRecord> & BaseSystemFields<Texpand>
export type MfasResponse<Texpand = unknown> = Required<MfasRecord> & BaseSystemFields<Texpand>
export type OtpsResponse<Texpand = unknown> = Required<OtpsRecord> & BaseSystemFields<Texpand>
export type SuperusersResponse<Texpand = unknown> = Required<SuperusersRecord> & AuthSystemFields<Texpand>
export type CategoriesResponse<Texpand = unknown> = Required<CategoriesRecord> & BaseSystemFields<Texpand>
export type DeletionsResponse<Texpand = unknown> = Required<DeletionsRecord> & BaseSystemFields<Texpand>
export type EventMaterielResponse<Tspecs = unknown, Texpand = unknown> = Required<EventMaterielRecord<Tspecs>> & BaseSystemFields<Texpand>
export type EventTodosResponse<Texpand = unknown> = Required<EventTodosRecord> & BaseSystemFields<Texpand>
export type EventsResponse<Tcontributors = unknown, Tdate = unknown, Tmeals = unknown, TpublicTeams = unknown, Ttodos = unknown, Texpand = unknown> = Required<EventsRecord<Tcontributors, Tdate, Tmeals, TpublicTeams, Ttodos>> & BaseSystemFields<Texpand>
export type IngredientNutritionResponse<Tvalues = unknown, Texpand = unknown> = Required<IngredientNutritionRecord<Tvalues>> & BaseSystemFields<Texpand>
export type IngredientPricesResponse<Texpand = unknown> = Required<IngredientPricesRecord> & BaseSystemFields<Texpand>
export type IngredientsResponse<Tallergens = unknown, Tsaisons = unknown, Texpand = unknown> = Required<IngredientsRecord<Tallergens, Tsaisons>> & BaseSystemFields<Texpand>
export type LocksResponse<Texpand = unknown> = Required<LocksRecord> & BaseSystemFields<Texpand>
export type MailingsResponse<TaudienceSnapshot = unknown, Tresults = unknown, Texpand = unknown> = Required<MailingsRecord<TaudienceSnapshot, Tresults>> & BaseSystemFields<Texpand>
export type MaterielResponse<Texpand = unknown> = Required<MaterielRecord> & BaseSystemFields<Texpand>
export type MaterielCatalogResponse<Taliases = unknown, Texpand = unknown> = Required<MaterielCatalogRecord<Taliases>> & BaseSystemFields<Texpand>
export type MaterielLoanResponse<Tmateriels = unknown, Tmodifications = unknown, Texpand = unknown> = Required<MaterielLoanRecord<Tmateriels, Tmodifications>> & BaseSystemFields<Texpand>
export type ProductsResponse<TmergedFrom = unknown, TpreviousNames = unknown, Tspecs = unknown, TstockReel = unknown, Tstore = unknown, TtotalNeededOverride = unknown, Twho = unknown, Texpand = unknown> = Required<ProductsRecord<TmergedFrom, TpreviousNames, Tspecs, TstockReel, Tstore, TtotalNeededOverride, Twho>> & BaseSystemFields<Texpand>
export type PurchasesResponse<Tstore = unknown, Texpand = unknown> = Required<PurchasesRecord<Tstore>> & BaseSystemFields<Texpand>
export type RecipeReviewsResponse<Texpand = unknown> = Required<RecipeReviewsRecord> & BaseSystemFields<Texpand>
export type RecipeRevisionsResponse<Tsnapshot = unknown, Texpand = unknown> = Required<RecipeRevisionsRecord<Tsnapshot>> & BaseSystemFields<Texpand>
export type RecipeStatsResponse<Texpand = unknown> = Required<RecipeStatsRecord> & BaseSystemFields<Texpand>
export type RecipesResponse<Tastuces = unknown, Tcategories = unknown, Tingredients = unknown, Tmateriel = unknown, TprepAlt = unknown, Tregime = unknown, Tsaison = unknown, Tteams = unknown, Texpand = unknown> = Required<RecipesRecord<Tastuces, Tcategories, Tingredients, Tmateriel, TprepAlt, Tregime, Tsaison, Tteams>> & BaseSystemFields<Texpand>
export type ShareLinksResponse<Texpand = unknown> = Required<ShareLinksRecord> & BaseSystemFields<Texpand>
export type TeamBorrowerSettingsResponse<Texpand = unknown> = Required<TeamBorrowerSettingsRecord> & BaseSystemFields<Texpand>
export type TeamBorrowersResponse<Texpand = unknown> = Required<TeamBorrowersRecord> & BaseSystemFields<Texpand>
export type TeamContactRequestsResponse<Tmessages = unknown, Texpand = unknown> = Required<TeamContactRequestsRecord<Tmessages>> & BaseSystemFields<Texpand>
export type TeamPagesResponse<Texpand = unknown> = Required<TeamPagesRecord> & BaseSystemFields<Texpand>
export type TeamdocsResponse<Ttags = unknown, Texpand = unknown> = Required<TeamdocsRecord<Ttags>> & BaseSystemFields<Texpand>
export type TeamsResponse<Texpand = unknown> = Required<TeamsRecord> & BaseSystemFields<Texpand>
export type UsersResponse<Texpand = unknown> = Required<UsersRecord> & AuthSystemFields<Texpand>

// Types containing all Records and Responses, useful for creating typing helper functions

export type CollectionRecords = {
	_authOrigins: AuthoriginsRecord
	_externalAuths: ExternalauthsRecord
	_mfas: MfasRecord
	_otps: OtpsRecord
	_superusers: SuperusersRecord
	categories: CategoriesRecord
	deletions: DeletionsRecord
	event_materiel: EventMaterielRecord
	event_todos: EventTodosRecord
	events: EventsRecord
	ingredient_nutrition: IngredientNutritionRecord
	ingredient_prices: IngredientPricesRecord
	ingredients: IngredientsRecord
	locks: LocksRecord
	mailings: MailingsRecord
	materiel: MaterielRecord
	materiel_catalog: MaterielCatalogRecord
	materiel_loan: MaterielLoanRecord
	products: ProductsRecord
	purchases: PurchasesRecord
	recipe_reviews: RecipeReviewsRecord
	recipe_revisions: RecipeRevisionsRecord
	recipe_stats: RecipeStatsRecord
	recipes: RecipesRecord
	share_links: ShareLinksRecord
	team_borrower_settings: TeamBorrowerSettingsRecord
	team_borrowers: TeamBorrowersRecord
	team_contact_requests: TeamContactRequestsRecord
	team_pages: TeamPagesRecord
	teamdocs: TeamdocsRecord
	teams: TeamsRecord
	users: UsersRecord
}

export type CollectionResponses = {
	_authOrigins: AuthoriginsResponse
	_externalAuths: ExternalauthsResponse
	_mfas: MfasResponse
	_otps: OtpsResponse
	_superusers: SuperusersResponse
	categories: CategoriesResponse
	deletions: DeletionsResponse
	event_materiel: EventMaterielResponse
	event_todos: EventTodosResponse
	events: EventsResponse
	ingredient_nutrition: IngredientNutritionResponse
	ingredient_prices: IngredientPricesResponse
	ingredients: IngredientsResponse
	locks: LocksResponse
	mailings: MailingsResponse
	materiel: MaterielResponse
	materiel_catalog: MaterielCatalogResponse
	materiel_loan: MaterielLoanResponse
	products: ProductsResponse
	purchases: PurchasesResponse
	recipe_reviews: RecipeReviewsResponse
	recipe_revisions: RecipeRevisionsResponse
	recipe_stats: RecipeStatsResponse
	recipes: RecipesResponse
	share_links: ShareLinksResponse
	team_borrower_settings: TeamBorrowerSettingsResponse
	team_borrowers: TeamBorrowersResponse
	team_contact_requests: TeamContactRequestsResponse
	team_pages: TeamPagesResponse
	teamdocs: TeamdocsResponse
	teams: TeamsResponse
	users: UsersResponse
}

// Utility types for create/update operations

type ProcessCreateAndUpdateFields<T> = Omit<{
	// Omit AutoDate fields
	[K in keyof T as Extract<T[K], IsoAutoDateString> extends never ? K : never]: 
		// Convert FileNameString to File
		T[K] extends infer U ? 
			U extends (FileNameString | FileNameString[]) ? 
				U extends any[] ? File[] : File 
			: U
		: never
}, 'id'>

// Create type for Auth collections
export type CreateAuth<T> = {
	id?: RecordIdString
	email: string
	emailVisibility?: boolean
	password: string
	passwordConfirm: string
	verified?: boolean
} & ProcessCreateAndUpdateFields<T>

// Create type for Base collections
export type CreateBase<T> = {
	id?: RecordIdString
} & ProcessCreateAndUpdateFields<T>

// Update type for Auth collections
export type UpdateAuth<T> = Partial<
	Omit<ProcessCreateAndUpdateFields<T>, keyof AuthSystemFields>
> & {
	email?: string
	emailVisibility?: boolean
	oldPassword?: string
	password?: string
	passwordConfirm?: string
	verified?: boolean
}

// Update type for Base collections
export type UpdateBase<T> = Partial<
	Omit<ProcessCreateAndUpdateFields<T>, keyof BaseSystemFields>
>

// Get the correct create type for any collection
export type Create<T extends keyof CollectionResponses> =
	CollectionResponses[T] extends AuthSystemFields
		? CreateAuth<CollectionRecords[T]>
		: CreateBase<CollectionRecords[T]>

// Get the correct update type for any collection
export type Update<T extends keyof CollectionResponses> =
	CollectionResponses[T] extends AuthSystemFields
		? UpdateAuth<CollectionRecords[T]>
		: UpdateBase<CollectionRecords[T]>

// Type for usage with type asserted PocketBase instance
// https://github.com/pocketbase/js-sdk#specify-typescript-definitions

export type TypedPocketBase = {
	collection<T extends keyof CollectionResponses>(
		idOrName: T
	): RecordService<CollectionResponses[T]>
} & PocketBase
