export interface WorkspaceSummary {
  id: string;
  name: string;
}

export interface SessionInfoResponse {
  success: boolean;
  auth_type: string;
  scope_type: 'account' | 'workspace';
  role: string;
  scopes: string[];
  workspace_id: string | null;
  workspace_name: string | null;
  workspaces: WorkspaceSummary[];
}

export interface SellerProfile {
  company_name?: string;
  contact_name?: string;
  website?: string;
  logo_url?: string;
  favicon_url?: string;
  booking_url?: string;
  default_currency?: string;
  default_language?: string;
  active_language?: string;
  available_languages?: string[];
  offer_summary?: string;
  pricing_summary?: string;
  case_studies?: string;
}

export interface OfferPlaybookSummary {
  offer_id: string;
  offer_name?: string;
  target_icp?: string;
  is_default?: boolean;
}

export interface PlaybookResponse {
  success: boolean;
  workspace_id: string;
  active_offer_id?: string | null;
  offers?: OfferPlaybookSummary[];
  seller_profile: SellerProfile;
  stored_documents: Array<Record<string, unknown>>;
}

export interface ProspectSummary {
  id: string;
  name: string;
  website?: string;
  industry?: string;
  brand_kit?: {
    accent_color?: string;
    primary_color?: string;
    has_logo?: boolean;
    status?: string;
  } | null;
}

export interface DeckSummary {
  project_id: number;
  name: string;
  app_type?: string;
  slug: string;
  is_blueprint?: boolean;
  status: string;
  language?: string;
  company_name?: string;
  company_id?: string;
  views?: number;
  public_url?: string;
  preview_url?: string;
  edit_url?: string;
  manage_url?: string;
}

export interface BlueprintSchemaResponse {
  success: boolean;
  blueprint_id: number;
  title: string;
  is_blueprint: boolean;
  language?: string;
  theme_mode?: string;
  slots: Array<Record<string, unknown>>;
  example_payload?: Record<string, unknown>;
}
