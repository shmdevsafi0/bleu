export interface DocumentCategory {
  code: string;
  nom_ar: string;
  nom_fr: string;
  couleur: string;
  logo_url: string;
  slogan: string;
}

export interface DocumentHeaderData {
  category: DocumentCategory;
  categoryLogoSrc: string;
}

export const MUTAQADDIM_CATEGORY: DocumentCategory = {
  code: "braeim-achbal-zahrat",
  nom_ar: "مرحلة الأشبال والزهارات والبراعم",
  nom_fr: "Braeim, Achbal & Zahrat",
  couleur: "#1E3A8A",
  logo_url: "/assets/logos/achbal.png",
  slogan: "خدمة الصالح العام",
};

export const QADA_MARAHIL_CATEGORY: DocumentCategory = {
  code: "qada-marahil",
  nom_ar: "قادة المراحل",
  nom_fr: "Qada Marahil",
  couleur: "#1f6f3f",
  logo_url: "/assets/logos/shm-safi.png",
  slogan: "",
};

export async function resolveDocumentHeader(): Promise<DocumentHeaderData> {
  return {
    category: MUTAQADDIM_CATEGORY,
    categoryLogoSrc: MUTAQADDIM_CATEGORY.logo_url,
  };
}
