export type InquiryStatusCategory = 'zaprimljeno' | 'uradu' | 'zavrseno';

/**
 * Određuje kategoriju statusa za istraživački upit:
 * - unassigned / pending -> zaprimljeno
 * - active -> uradu
 * - completed / rejected -> zavrseno
 */
export function getInquiryStatusCategory(status?: string): InquiryStatusCategory {
  const s = (status || '').trim().toLowerCase();
  if (s === 'active' || s === 'u_radu' || s === 'uradu') return 'uradu';
  if (s === 'completed' || s === 'rejected' || s === 'zavrseno' || s === 'done') return 'zavrseno';
  return 'zaprimljeno';
}

export interface InquiryPermissions {
  zaprimljeno: { view: boolean; edit: boolean };
  uradu: { view: boolean; edit: boolean };
  zavrseno: { view: boolean; edit: boolean };
  canViewAny: boolean;
  canEditAny: boolean;
  hasAssignedAccess: boolean;
}

export interface InquiryCaseCapabilities {
  isAdmin: boolean;
  isModerator: boolean;
  isAssignedResearcher: boolean;
  isClosedLocked: boolean;
  category: InquiryStatusCategory;
  perms: InquiryPermissions;
  hasStageView: boolean;
  hasStageEdit: boolean;
  canView: boolean;
  canEdit: boolean;
  canUploadFiles: boolean;
  canCloseCase: boolean;
  canReopenCase: boolean;
  canReassign: boolean;
  canSendOfficialEmail: boolean;
  canDeleteCase: boolean;
}

/**
 * Provjerava je li istraživački predmet dodijeljen navedenom korisniku (istraživaču).
 * Primarno uspoređuje numerički `assigned_to_id`, a fallback po imenu koristi samo
 * kada `assigned_to_id` nije postavljen u bazi.
 */
export function isInquiryAssignedToUser(inquiry?: any, user?: any): boolean {
  if (!inquiry || !user) return false;
  const userId = Number(user.id);
  const rawAssignedId = inquiry.assigned_to_id;
  const hasAssignedId =
    rawAssignedId !== null &&
    rawAssignedId !== undefined &&
    String(rawAssignedId).trim() !== '' &&
    Number(rawAssignedId) > 0;

  if (hasAssignedId) {
    return Number.isFinite(userId) && userId > 0 && Number(rawAssignedId) === userId;
  }

  const assignedName = String(inquiry.assigned_to_name || '').trim().toLowerCase();
  const userName = String(user.name || '').trim().toLowerCase();
  return Boolean(assignedName && userName && assignedName === userName);
}

export function parseAccessRights(raw: any): Record<string, any> {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (typeof parsed === 'string') {
        return parseAccessRights(parsed);
      }
      return typeof parsed === 'object' && parsed !== null ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof raw === 'object' ? raw : {};
}

/**
 * Vraća sigurno parsirana prava pristupa korisnika (spaja accessRights i access_rights).
 */
export function getUserAccessRights(user?: any): Record<string, any> {
  if (!user) return {};
  const raw = user.accessRights !== undefined && user.accessRights !== null
    ? user.accessRights
    : user.access_rights;
  const parsed = parseAccessRights(raw);
  if (user.access_rights && user.access_rights !== raw) {
    const fallbackParsed = parseAccessRights(user.access_rights);
    return { ...fallbackParsed, ...parsed };
  }
  return parsed;
}

/**
 * Vraća prava pristupa korisnika za 3 razine upita i istraživanja:
 * - ZAPRIMLJENO (pogled, uređivanje)
 * - U RADU (pogled, uređivanje)
 * - ZAVRŠENO (pogled, uređivanje)
 */
export function getInquiryPermissions(user?: any): InquiryPermissions {
  if (!user) {
    return {
      zaprimljeno: { view: false, edit: false },
      uradu: { view: false, edit: false },
      zavrseno: { view: false, edit: false },
      canViewAny: false,
      canEditAny: false,
      hasAssignedAccess: false,
    };
  }

  // Administrator i Moderator imaju pune ovlasti nad svim razinama
  if (user.role === 'admin' || user.role === 'moderator') {
    return {
      zaprimljeno: { view: true, edit: true },
      uradu: { view: true, edit: true },
      zavrseno: { view: true, edit: true },
      canViewAny: true,
      canEditAny: true,
      hasAssignedAccess: false,
    };
  }

  const isExternal = user.role === 'external';
  const hasAssignedAccess = Boolean(user.hasAssignedInquiries || isExternal);
  const ar = getUserAccessRights(user);
  const hasGranularKeys =
    ar.research_inquiries_zaprimljeno !== undefined ||
    ar.research_inquiries_uradu !== undefined ||
    ar.research_inquiries_zavrseno !== undefined;

  if (hasGranularKeys) {
    const zapEdit = ar.research_inquiries_zaprimljeno?.edit === true;
    const zapView = ar.research_inquiries_zaprimljeno?.view === true || zapEdit;

    const uraduEdit = ar.research_inquiries_uradu?.edit === true;
    const uraduView = ar.research_inquiries_uradu?.view === true || uraduEdit;

    const zavEdit = ar.research_inquiries_zavrseno?.edit === true;
    const zavView = ar.research_inquiries_zavrseno?.view === true || zavEdit;

    const zaprimljeno = { view: zapView, edit: zapEdit };
    const uradu = { view: uraduView, edit: uraduEdit };
    const zavrseno = { view: zavView, edit: zavEdit };

    return {
      zaprimljeno,
      uradu,
      zavrseno,
      canViewAny: zaprimljeno.view || uradu.view || zavrseno.view || hasAssignedAccess,
      canEditAny: zaprimljeno.edit || uradu.edit || zavrseno.edit,
      hasAssignedAccess,
    };
  }

  // Fallback ako su postavljena samo stara zbirna research_inquiries prava
  const base = ar.research_inquiries;
  if (base && typeof base === 'object') {
    const legacyEdit = base.edit === true;
    const legacyView = base.view === true || legacyEdit;
    return {
      zaprimljeno: { view: legacyView, edit: legacyEdit },
      uradu: { view: legacyView, edit: legacyEdit },
      zavrseno: { view: legacyView, edit: legacyEdit },
      canViewAny: legacyView || hasAssignedAccess,
      canEditAny: legacyEdit,
      hasAssignedAccess,
    };
  }

  return {
    zaprimljeno: { view: false, edit: false },
    uradu: { view: false, edit: false },
    zavrseno: { view: false, edit: false },
    canViewAny: hasAssignedAccess,
    canEditAny: false,
    hasAssignedAccess,
  };
}

/**
 * Određuje stvarne ovlasti nad pojedinim istraživačkim predmetom.
 * Dodijeljeni istraživač automatski ima pravo pregleda, dopune bilješki/rezultata,
 * dodavanja datoteka te zatvaranja svog predmeta.
 * Zatvoreni predmet je zaključan za uređivanje svima, a ponovno ga može otvoriti isključivo Administrator.
 */
export function getInquiryCaseCapabilities(inquiry?: any, user?: any): InquiryCaseCapabilities {
  const perms = getInquiryPermissions(user);
  const category = getInquiryStatusCategory(inquiry?.status);
  const rawStatus = String(inquiry?.status || '').trim().toLowerCase();
  const isClosedLocked = category === 'zavrseno' && rawStatus !== 'rejected';
  const isAdmin = String(user?.role || '').trim().toLowerCase() === 'admin';
  const isModerator = String(user?.role || '').trim().toLowerCase() === 'moderator';
  const isAssignedResearcher = isInquiryAssignedToUser(inquiry, user);

  const hasStageView = Boolean(isAdmin || isModerator || perms[category]?.view);
  const hasStageEdit = Boolean(isAdmin || isModerator || perms[category]?.edit);

  const canView = Boolean(hasStageView || isAssignedResearcher);
  const canEdit = isClosedLocked ? false : Boolean(hasStageEdit || isAssignedResearcher);

  return {
    isAdmin,
    isModerator,
    isAssignedResearcher,
    isClosedLocked,
    category,
    perms,
    hasStageView,
    hasStageEdit,
    canView,
    canEdit,
    canUploadFiles: canEdit,
    canCloseCase: isClosedLocked ? false : Boolean(isAdmin || isModerator || perms.zavrseno.edit || isAssignedResearcher),
    canReopenCase: Boolean(isClosedLocked && isAdmin),
    canReassign: isClosedLocked ? false : hasStageEdit,
    canSendOfficialEmail: isClosedLocked ? false : hasStageEdit,
    canDeleteCase: isClosedLocked ? Boolean(isAdmin) : hasStageEdit,
  };
}

/**
 * Pravila za Funkcije u društvu:
 * - Vidjeti mogu po defaultu svi koji se prijave u sustav, osim ako im nije eksplicitno isključeno (view === false)
 * - Uređivati mogu admin, moderator ili član kojem je uključeno edit === true
 */
export function getFunctionsPermissions(user?: any): { view: boolean; edit: boolean } {
  if (!user) return { view: false, edit: false };
  if (user.role === 'external') return { view: false, edit: false };
  if (user.role === 'admin' || user.role === 'moderator') {
    return { view: true, edit: true };
  }
  const ar = getUserAccessRights(user);
  const fnRight = ar.functions;
  const edit = fnRight?.edit === true;
  const view = fnRight?.view !== false || edit;
  return { view, edit };
}

export type MemberActionPermissionKey =
  | 'member_action_dopuna_podataka'
  | 'member_action_posalji_pozivnicu'
  | 'member_action_rodjendanske_cestitke'
  | 'member_action_duplikati'
  | 'member_action_ciscenje_datuma_uplata'
  | 'member_action_uvezi_clanove'
  | 'member_action_obavijesti_za_placanje'
  | 'member_action_obavijest_tijelima'
  | 'member_action_uvoz_bankovnog_izvoda';

export interface MemberActionPermissionItem {
  key: MemberActionPermissionKey;
  prop:
    | 'dopuna_podataka'
    | 'posalji_pozivnicu'
    | 'rodjendanske_cestitke'
    | 'duplikati'
    | 'ciscenje_datuma_uplata'
    | 'uvezi_clanove'
    | 'obavijesti_za_placanje'
    | 'obavijest_tijelima'
    | 'uvoz_bankovnog_izvoda';
  label: string;
  description: string;
}

export const MEMBER_ACTION_PERMISSIONS_LIST: MemberActionPermissionItem[] = [
  {
    key: 'member_action_dopuna_podataka',
    prop: 'dopuna_podataka',
    label: 'Dopuna podataka članova (pojedinačno i skupno)',
    description: 'Slanje pojedinačne i skupne poveznice + PDF obrasca za dopunu podataka člana',
  },
  {
    key: 'member_action_posalji_pozivnicu',
    prop: 'posalji_pozivnicu',
    label: 'Pošalji pozivnicu',
    description: 'Slanje pozivnice s korisničkim podacima i lozinkom članu',
  },
  {
    key: 'member_action_rodjendanske_cestitke',
    prop: 'rodjendanske_cestitke',
    label: 'Pošalji rođendanske čestitke',
    description: 'Pregled i slanje rođendanske čestitke članovima',
  },
  {
    key: 'member_action_duplikati',
    prop: 'duplikati',
    label: 'Kontrola kvalitete baze (Duplikati, datumi i matični brojevi)',
    description: 'Pregled i filtriranje duplikata, neispravnih datuma te kontrola matičnih brojeva',
  },
  {
    key: 'member_action_ciscenje_datuma_uplata',
    prop: 'ciscenje_datuma_uplata',
    label: 'Čišćenje datuma i uplata',
    description: 'Alat za skupno usklađivanje datuma rođenja, upisa i uplata članarina',
  },
  {
    key: 'member_action_uvezi_clanove',
    prop: 'uvezi_clanove',
    label: 'Uvezi članove',
    description: 'Uvoz članova iz Excel / CSV tablica u sustav',
  },
  {
    key: 'member_action_obavijesti_za_placanje',
    prop: 'obavijesti_za_placanje',
    label: 'Obavijesti za plaćanje',
    description: 'Skupno i pojedinačno slanje 1. i 2. podsjetnika za plaćanje članarine',
  },
  {
    key: 'member_action_obavijest_tijelima',
    prop: 'obavijest_tijelima',
    label: 'Obavijest članovima tijela',
    description: 'Slanje unificiranih službenih e-mail obavijesti trenutnom sastavu tijela društva (uklj. testni mail)',
  },
  {
    key: 'member_action_uvoz_bankovnog_izvoda',
    prop: 'uvoz_bankovnog_izvoda',
    label: 'Uvoz bankovnog izvoda (CSV / XML / Excel)',
    description: 'Učitavanje bankovnog izvoda i potvrda uparenih uplata članarina i donacija',
  },
];

export interface MemberActionPermissions {
  zatrazi_dopunu: boolean;
  posalji_pozivnicu: boolean;
  rodjendanske_cestitke: boolean;
  duplikati: boolean;
  krivi_datumi: boolean;
  ciscenje_datuma_uplata: boolean;
  dopuna_podataka: boolean;
  uvezi_clanove: boolean;
  obavijesti_za_placanje: boolean;
  obavijest_tijelima: boolean;
  uvoz_bankovnog_izvoda: boolean;
  hasAnyMemberAction: boolean;
}

/**
 * Granularne ovlasti za alate i akcije nad članovima:
 * - Administrator (role === 'admin') ima potpuna prava na sve (sve true).
 * - Svi ostali korisnici dobivaju pristup samo za one funkcije koje su im pojedinačno odobrene.
 */
export function getMemberActionPermissions(user?: any): MemberActionPermissions {
  if (!user) {
    return {
      zatrazi_dopunu: false,
      posalji_pozivnicu: false,
      rodjendanske_cestitke: false,
      duplikati: false,
      krivi_datumi: false,
      ciscenje_datuma_uplata: false,
      dopuna_podataka: false,
      uvezi_clanove: false,
      obavijesti_za_placanje: false,
      obavijest_tijelima: false,
      uvoz_bankovnog_izvoda: false,
      hasAnyMemberAction: false,
    };
  }

  if (user.role === 'admin') {
    return {
      zatrazi_dopunu: true,
      posalji_pozivnicu: true,
      rodjendanske_cestitke: true,
      duplikati: true,
      krivi_datumi: true,
      ciscenje_datuma_uplata: true,
      dopuna_podataka: true,
      uvezi_clanove: true,
      obavijesti_za_placanje: true,
      obavijest_tijelima: true,
      uvoz_bankovnog_izvoda: true,
      hasAnyMemberAction: true,
    };
  }

  const ar = getUserAccessRights(user);
  const hasKey = (key: string): boolean => {
    const entry = ar[key];
    if (entry === true) return true;
    return Boolean(entry?.edit === true || entry?.view === true);
  };

  // Spojena kompatibilna prava (unatrag kompatibilno sa starim zapisima u bazi)
  const dopuna = hasKey('member_action_dopuna_podataka') || hasKey('member_action_zatrazi_dopunu');
  const kvaliteta = hasKey('member_action_duplikati') || hasKey('member_action_krivi_datumi');

  const perms = {
    zatrazi_dopunu: dopuna,
    posalji_pozivnicu: hasKey('member_action_posalji_pozivnicu'),
    rodjendanske_cestitke: hasKey('member_action_rodjendanske_cestitke'),
    duplikati: kvaliteta,
    krivi_datumi: kvaliteta,
    ciscenje_datuma_uplata: hasKey('member_action_ciscenje_datuma_uplata'),
    dopuna_podataka: dopuna,
    uvezi_clanove: hasKey('member_action_uvezi_clanove'),
    obavijesti_za_placanje: hasKey('member_action_obavijesti_za_placanje'),
    obavijest_tijelima: hasKey('member_action_obavijest_tijelima'),
    uvoz_bankovnog_izvoda: hasKey('member_action_uvoz_bankovnog_izvoda'),
  };

  return {
    ...perms,
    hasAnyMemberAction: Object.values(perms).some(Boolean),
  };
}

export type AppModulePermissionKey =
  | 'members'
  | 'functions'
  | 'finances'
  | 'meetings'
  | 'polls'
  | 'projects'
  | 'research_inquiries_zaprimljeno'
  | 'research_inquiries_uradu'
  | 'research_inquiries_zavrseno'
  | 'lectures'
  | 'library'
  | 'digital_library'
  | 'ai_library'
  | 'karta'
  | 'indeks'
  | 'gmail'
  | 'contacts'
  | 'archive'
  | 'drive'
  | 'links'
  | 'reports'
  | 'metrics'
  | 'chronicle'
  | 'logs';

export type AppModuleGroupId =
  | 'clanstvo'
  | 'financije'
  | 'strucni_rad'
  | 'komunikacija'
  | 'izvjesca_nadzor';

export interface AppModulePermissionItem {
  key: AppModulePermissionKey;
  label: string;
  description: string;
  group: AppModuleGroupId;
  defaultView?: boolean;
}

export const APP_MODULE_GROUPS: Array<{ id: AppModuleGroupId; title: string }> = [
  { id: 'clanstvo', title: 'Članstvo i tijela' },
  { id: 'financije', title: 'Financije i donacije' },
  { id: 'strucni_rad', title: 'Stručni rad i baština' },
  { id: 'komunikacija', title: 'Komunikacija i dokumenti' },
  { id: 'izvjesca_nadzor', title: 'Izvještaji i nadzor' },
];

export const APP_MODULE_PERMISSIONS_LIST: AppModulePermissionItem[] = [
  {
    key: 'members',
    label: 'Članovi',
    description: 'Pristup matičnoj knjizi članova, osobnim podacima i statusima',
    group: 'clanstvo',
  },
  {
    key: 'functions',
    label: 'Funkcije u društvu',
    description: 'Pregled i uređivanje ustroja tijela društva i aktivnih mandata',
    group: 'clanstvo',
    defaultView: true,
  },
  {
    key: 'meetings',
    label: 'Sjednice',
    description: 'Dnevni redovi, zapisnici, prisutnost i odluke sjednica odbora',
    group: 'clanstvo',
  },
  {
    key: 'polls',
    label: 'Glasovanja i ankete',
    description: 'Kreiranje i upravljanje elektroničkim glasovanjima i anketama',
    group: 'clanstvo',
  },
  {
    key: 'lectures',
    label: 'Predavanja i druženja',
    description: 'Organizacija predavanja, tribina, najava i popratne dokumentacije',
    group: 'clanstvo',
  },
  {
    key: 'finances',
    label: 'Financije i članarine',
    description: 'Zasebni modul /finances: uplate članarina, dugovanja, podsjetnici i uvoz izvoda',
    group: 'financije',
  },
  {
    key: 'research_inquiries_zaprimljeno',
    label: 'Istraživanja: Zaprimljeno',
    description: 'Novi i nedodijeljeni rodoslovni upiti građana na čekanju',
    group: 'strucni_rad',
  },
  {
    key: 'research_inquiries_uradu',
    label: 'Istraživanja: U radu',
    description: 'Aktivna istraživanja, slanje provjera statusa i kronološki odgovori',
    group: 'strucni_rad',
  },
  {
    key: 'research_inquiries_zavrseno',
    label: 'Istraživanja: Završeno',
    description: 'Dovršeni i arhivirani istraživački predmeti te rezultati obrade',
    group: 'strucni_rad',
  },
  {
    key: 'projects',
    label: 'Projekti',
    description: 'Radni zadaci, projektni timovi, doprinositelji i tijek projekata',
    group: 'strucni_rad',
  },
  {
    key: 'library',
    label: 'Fizička knjižnica',
    description: 'Katalog fizičkih knjiga, posudbe, autorska prava, časopisi, ustanove i označavanje knjiga za Digitalnu knjižnicu',
    group: 'strucni_rad',
  },
  {
    key: 'digital_library',
    label: 'Digitalna knjižnica',
    description: 'Odvojena baza digitalnih knjiga: FTS5 pretraga sadržaja, uređivanje digitalnih knjiga, metapodataka i OCR stranica (neovisno o članstvu u tijelima društva)',
    group: 'strucni_rad',
  },
  {
    key: 'archive',
    label: 'Arhiv građe',
    description: 'Popis svih članova (uklj. preminule) s kontaktima i evidencijom prikupljanja arhivske građe',
    group: 'strucni_rad',
  },
  {
    key: 'karta',
    label: 'Karta rodoslovnih istraživanja',
    description: 'Upravljanje javnom kartom istraživanja, prijavama, izmjenama, zahtjevima za kontakt, uvozom i slojevima (can_manage_karta)',
    group: 'strucni_rad',
  },
  {
    key: 'indeks',
    label: 'Rodoslovni indeks',
    description: 'Evidencija zaprimljenih GEDCOM, ZIP i ostalih datoteka za Hrvatski rodoslovni indeks (/admin/indeks)',
    group: 'strucni_rad',
  },
  {
    key: 'links',
    label: 'Korisni linkovi',
    description: 'Baza provjerenih rodoslovnih poveznica i istraživačkih izvora',
    group: 'strucni_rad',
  },
  {
    key: 'gmail',
    label: 'E-pošta (Inbox)',
    description: 'Čitanje i odgovaranje na službenu e-poštu društva iz Inboxa',
    group: 'komunikacija',
  },
  {
    key: 'contacts',
    label: 'Adresar',
    description: 'Kontakti ustanova, arhiva, župa, suradnika i institucija',
    group: 'komunikacija',
  },
  {
    key: 'drive',
    label: 'Google Drive',
    description: 'Pregled i preuzimanje povezanih dokumenata iz oblaka društva',
    group: 'komunikacija',
  },
  {
    key: 'reports',
    label: 'Izvješća',
    description: 'Statistike i generiranje PDF/Excel izvješća o radu za Skupštinu',
    group: 'izvjesca_nadzor',
  },
  {
    key: 'metrics',
    label: 'Metrika i statistika',
    description: 'Pregled posjeta, jedinstvenih posjetitelja, mjesečnih trendova i analitike za Digitalnu knjižnicu, Kartu istraživanja i buduće projekte',
    group: 'izvjesca_nadzor',
  },
  {
    key: 'chronicle',
    label: 'Ljetopis društva',
    description: 'Uređivanje i pregled povijesnog ljetopisa i kronike događaja',
    group: 'izvjesca_nadzor',
  },
  {
    key: 'logs',
    label: 'Dnevnik rada',
    description: 'Pregled evidencije aktivnosti korisnika, prijava i poslanih mailova',
    group: 'izvjesca_nadzor',
  },
];

export function canAccessFinancesModule(user?: any): boolean {
  if (!user) return false;
  if (user.role === 'external') return false;
  if (user.role === 'admin' || user.role === 'moderator') return true;
  const ar = getUserAccessRights(user);
  if (ar.finances?.view === true || ar.finances?.edit === true) return true;
  const actions = getMemberActionPermissions(user);
  return Boolean(actions.obavijesti_za_placanje || actions.uvoz_bankovnog_izvoda);
}

export interface RolePermissionPreset {
  id: string;
  label: string;
  description: string;
  modules: Partial<Record<AppModulePermissionKey, { view: boolean; edit: boolean }>>;
  actions: MemberActionPermissionKey[];
}

export const ROLE_PERMISSION_PRESETS: RolePermissionPreset[] = [
  {
    id: 'tajnik',
    label: 'Tajnik',
    description: 'Članstvo, funkcije, sjednice, predavanja, e-pošta, adresar, Drive, dopune, pozivnice i obavijesti tijelima',
    modules: {
      members: { view: true, edit: true },
      functions: { view: true, edit: true },
      meetings: { view: true, edit: true },
      polls: { view: true, edit: true },
      lectures: { view: true, edit: true },
      gmail: { view: true, edit: true },
      contacts: { view: true, edit: true },
      drive: { view: true, edit: true },
      reports: { view: true, edit: false },
      chronicle: { view: true, edit: true },
    },
    actions: [
      'member_action_dopuna_podataka',
      'member_action_posalji_pozivnicu',
      'member_action_rodjendanske_cestitke',
      'member_action_duplikati',
      'member_action_obavijest_tijelima',
      'member_action_uvezi_clanove',
    ],
  },
  {
    id: 'blagajnik',
    label: 'Blagajnik',
    description: 'Zasebni modul Financije i članarine (uređivanje), uvoz bankovnog izvoda, podsjetnici za plaćanje, pregled članova i izvješća',
    modules: {
      finances: { view: true, edit: true },
      members: { view: true, edit: false },
      functions: { view: true, edit: false },
      reports: { view: true, edit: false },
    },
    actions: [
      'member_action_obavijesti_za_placanje',
      'member_action_uvoz_bankovnog_izvoda',
    ],
  },
  {
    id: 'istrazivac',
    label: 'Istraživač / Voditelj istraživanja',
    description: 'Sve faze istraživanja (Zaprimljeno, U radu, Završeno), fizička i digitalna knjižnica, linkovi, arhiv i Drive (pregled)',
    modules: {
      research_inquiries_zaprimljeno: { view: true, edit: true },
      research_inquiries_uradu: { view: true, edit: true },
      research_inquiries_zavrseno: { view: true, edit: true },
      library: { view: true, edit: false },
      digital_library: { view: true, edit: false },
      links: { view: true, edit: true },
      archive: { view: true, edit: false },
      drive: { view: true, edit: false },
      functions: { view: true, edit: false },
    },
    actions: [],
  },
  {
    id: 'knjiznicar',
    label: 'Knjižničar / Arhivist',
    description: 'Uređivanje fizičke i digitalne knjižnice, arhiva građe i korisnih linkova te pregled adresara i Drivea',
    modules: {
      library: { view: true, edit: true },
      digital_library: { view: true, edit: true },
      archive: { view: true, edit: true },
      links: { view: true, edit: true },
      contacts: { view: true, edit: false },
      drive: { view: true, edit: false },
      functions: { view: true, edit: false },
    },
    actions: [],
  },
  {
    id: 'urednik_digitalne_knjiznice',
    label: 'Urednik digitalne knjižnice',
    description: 'Posebna ovlast za pregled i uređivanje isključivo Digitalne knjižnice (digitalne knjige, OCR stranice, metapodaci i pretraga), bez potrebe članstva u tijelima društva',
    modules: {
      digital_library: { view: true, edit: true },
      functions: { view: true, edit: false },
    },
    actions: [],
  },
  {
    id: 'odbor',
    label: 'Član odbora (NO / UO)',
    description: 'Široki uvid bez izmjena: članovi, financije, sjednice, projekti, knjižnice, izvješća i ljetopis (samo pogled)',
    modules: {
      members: { view: true, edit: false },
      functions: { view: true, edit: false },
      finances: { view: true, edit: false },
      meetings: { view: true, edit: false },
      polls: { view: true, edit: false },
      lectures: { view: true, edit: false },
      projects: { view: true, edit: false },
      library: { view: true, edit: false },
      digital_library: { view: true, edit: false },
      reports: { view: true, edit: false },
      chronicle: { view: true, edit: false },
    },
    actions: [],
  },
  {
    id: 'clan',
    label: 'Obični član',
    description: 'Osnovni pristup: Nadzorna ploča, Moj kutak, Sjednice/Glasovanje i Funkcije u društvu (pogled)',
    modules: {
      functions: { view: true, edit: false },
    },
    actions: [],
  },
];

export function buildRightsFromPreset(presetId: string): Record<string, { view: boolean; edit: boolean }> {
  const preset = ROLE_PERMISSION_PRESETS.find((p) => p.id === presetId);
  const next: Record<string, { view: boolean; edit: boolean }> = {};

  for (const item of APP_MODULE_PERMISSIONS_LIST) {
    const target = preset?.modules[item.key];
    next[item.key] = target
      ? { view: Boolean(target.view || target.edit), edit: Boolean(target.edit) }
      : item.key === 'functions'
      ? { view: true, edit: false }
      : { view: false, edit: false };
  }

  for (const act of MEMBER_ACTION_PERMISSIONS_LIST) {
    const enabled = Boolean(preset?.actions.includes(act.key));
    next[act.key] = { view: enabled, edit: enabled };
  }

  // Drži legacy spojene ključeve usklađenima
  const dopunaOn = Boolean(next['member_action_dopuna_podataka']?.edit);
  const dupOn = Boolean(next['member_action_duplikati']?.edit);
  next['member_action_zatrazi_dopunu'] = { view: dopunaOn, edit: dopunaOn };
  next['member_action_krivi_datumi'] = { view: dupOn, edit: dupOn };

  return next;
}

export function getEffectiveModuleRight(
  rights: Record<string, any> | undefined,
  key: AppModulePermissionKey
): { view: boolean; edit: boolean } {
  const safeRights = rights || {};
  const existing = safeRights[key];
  if (existing && typeof existing === 'object') {
    const edit = existing.edit === true;
    const view =
      key === 'functions'
        ? existing.view !== false || edit
        : existing.view === true || edit;
    return { view, edit };
  }
  return key === 'functions' ? { view: true, edit: false } : { view: false, edit: false };
}

export function getPhysicalLibraryPermissions(user?: any): { view: boolean; edit: boolean } {
  if (!user) return { view: false, edit: false };
  const roleLower = String(user.role || '').trim().toLowerCase();
  if (roleLower === 'external') return { view: false, edit: false };
  if (roleLower === 'admin' || roleLower === 'moderator') return { view: true, edit: true };

  const ar = getUserAccessRights(user);
  // Članovi kojima je izdan isključivo portalni pristup Digitalnoj knjižnici nemaju uvid u Fizičku knjižnicu
  if (ar.library_only === true && ar.library?.edit !== true && !ar.digital_library) {
    return { view: false, edit: false };
  }
  const lib = ar.library;
  if (lib && typeof lib === 'object') {
    const edit = lib.edit === true;
    const view = lib.view === true || edit;
    return { view, edit };
  }
  return { view: false, edit: false };
}

export function getDigitalLibraryPermissions(user?: any): { view: boolean; edit: boolean } {
  if (!user) return { view: false, edit: false };
  const roleLower = String(user.role || '').trim().toLowerCase();
  if (roleLower === 'external') return { view: false, edit: false };
  if (roleLower === 'admin' || roleLower === 'moderator') return { view: true, edit: true };

  const ar = getUserAccessRights(user);
  const dl = ar.digital_library;
  if (dl && typeof dl === 'object') {
    const edit = dl.edit === true;
    const view = dl.view === true || edit;
    return { view, edit };
  }

  // Fallback isključivo za starije zapise dok digital_library nije eksplicitno postavljen
  const legacyEdit = ar.ai_library?.edit === true;
  const legacyView = Boolean(
    ar.library_only === true ||
      user.libraryOnly === true ||
      ar.ai_library?.view === true ||
      ar.ai_library?.edit === true ||
      ar.library?.view === true ||
      ar.library?.edit === true
  );
  return { view: legacyView || legacyEdit, edit: legacyEdit };
}

export function isLibraryOnlyUser(user?: any): boolean {
  if (!user) return false;
  const roleLower = String(user.role || '').trim().toLowerCase();
  if (roleLower === 'admin' || roleLower === 'moderator' || roleLower === 'external') return false;
  const ar = getUserAccessRights(user);
  // Urednik Digitalne knjižnice ili korisnik s pravom uređivanja ne smije biti zatvoren na /knjiznica
  if (ar.digital_library?.edit === true || ar.library?.edit === true) return false;
  if (user.libraryOnly === true) return true;
  return ar.library_only === true;
}

/**
 * Posebna ovlast za upravljanje modulom "Karta rodoslovnih istraživanja" (can_manage_karta).
 * Dopušteno isključivo administratoru ili članu kojem je u pravima pristupa izričito odobren modul `karta`
 * (ili zastavica `can_manage_karta`). Ne dodjeljuje se automatski moderatoru bez eksplicitne ovlasti.
 */
export function getKartaPermissions(user?: any): { view: boolean; edit: boolean } {
  if (!user) return { view: false, edit: false };
  const roleLower = String(user.role || '').trim().toLowerCase();
  if (roleLower === 'external') return { view: false, edit: false };
  if (roleLower === 'admin') return { view: true, edit: true };

  const ar = getUserAccessRights(user);
  if (ar.can_manage_karta === true || ar.can_manage_karta?.edit === true || ar.can_manage_karta?.view === true) {
    return { view: true, edit: true };
  }
  const k = ar.karta;
  if (k === true) return { view: true, edit: true };
  if (k && typeof k === 'object') {
    const edit = k.edit === true;
    const view = k.view === true || edit;
    return { view, edit };
  }
  return { view: false, edit: false };
}

export function canManageKarta(user?: any): boolean {
  const perms = getKartaPermissions(user);
  return Boolean(perms.view || perms.edit);
}
