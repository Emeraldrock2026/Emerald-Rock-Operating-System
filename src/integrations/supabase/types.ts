export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      allocations: {
        Row: {
          allocation_date: string
          client_request_id: string | null
          created_at: string
          created_by: string | null
          employee_id: string
          hours: number
          id: string
          needs_review: boolean
          note: string | null
          project_id: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          allocation_date: string
          client_request_id?: string | null
          created_at?: string
          created_by?: string | null
          employee_id: string
          hours: number
          id?: string
          needs_review?: boolean
          note?: string | null
          project_id: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          allocation_date?: string
          client_request_id?: string | null
          created_at?: string
          created_by?: string | null
          employee_id?: string
          hours?: number
          id?: string
          needs_review?: boolean
          note?: string | null
          project_id?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "allocations_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "allocations_tenant_id_project_id_fkey"
            columns: ["tenant_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      app_user_connections: {
        Row: {
          connection_key_ciphertext: string
          connector_id: string
          created_at: string
          id: string
          tenant_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          connection_key_ciphertext: string
          connector_id: string
          created_at?: string
          id?: string
          tenant_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          connection_key_ciphertext?: string
          connector_id?: string
          created_at?: string
          id?: string
          tenant_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "app_user_connections_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      appointment_commercials: {
        Row: {
          agreed_fee: number | null
          appointment_id: string
          charging_basis: string
          commencement_exception: Json | null
          created_at: string
          created_by: string | null
          defaults_confirmed: boolean
          defaults_version: number | null
          po_file_id: string | null
          po_file_version: number | null
          tenant_id: string
          terms: NonNullable<Json>
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          agreed_fee?: number | null
          appointment_id: string
          charging_basis?: string
          commencement_exception?: Json | null
          created_at?: string
          created_by?: string | null
          defaults_confirmed?: boolean
          defaults_version?: number | null
          po_file_id?: string | null
          po_file_version?: number | null
          tenant_id: string
          terms?: NonNullable<Json>
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          agreed_fee?: number | null
          appointment_id?: string
          charging_basis?: string
          commencement_exception?: Json | null
          created_at?: string
          created_by?: string | null
          defaults_confirmed?: boolean
          defaults_version?: number | null
          po_file_id?: string | null
          po_file_version?: number | null
          tenant_id?: string
          terms?: NonNullable<Json>
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "appointment_commercials_po_file_fk"
            columns: ["tenant_id", "po_file_id"]
            isOneToOne: false
            referencedRelation: "project_files"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "appointment_commercials_tenant_id_appointment_id_fkey"
            columns: ["tenant_id", "appointment_id"]
            isOneToOne: false
            referencedRelation: "project_appointments"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      appointment_contacts: {
        Row: {
          appointment_id: string
          contact_id: string
          created_at: string
          created_by: string | null
          id: string
          role: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          appointment_id: string
          contact_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          role: string
          tenant_id: string
        }
        Update: {
          appointment_id?: string
          contact_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          role?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "appointment_contacts_tenant_id_appointment_id_fkey"
            columns: ["tenant_id", "appointment_id"]
            isOneToOne: false
            referencedRelation: "project_appointments"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "appointment_contacts_tenant_id_contact_id_fkey"
            columns: ["tenant_id", "contact_id"]
            isOneToOne: false
            referencedRelation: "client_contacts"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      audit_log: {
        Row: {
          action: string
          actor_email: string | null
          actor_id: string | null
          category: string
          id: number
          new_values: Json | null
          occurred_at: string
          old_values: Json | null
          record_id: string | null
          record_table: string
          tenant_id: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_email?: string | null
          actor_id?: string | null
          category: string
          id?: never
          new_values?: Json | null
          occurred_at?: string
          old_values?: Json | null
          record_id?: string | null
          record_table: string
          tenant_id?: string | null
        }
        Update: {
          action?: string
          actor_email?: string | null
          actor_id?: string | null
          category?: string
          id?: never
          new_values?: Json | null
          occurred_at?: string
          old_values?: Json | null
          record_id?: string | null
          record_table?: string
          tenant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "audit_log_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      budget_adjustments: {
        Row: {
          amount: number
          created_at: string
          created_by: string | null
          effective_on: string
          id: string
          project_id: string
          reason: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          created_by?: string | null
          effective_on: string
          id?: string
          project_id: string
          reason: string
          tenant_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          created_by?: string | null
          effective_on?: string
          id?: string
          project_id?: string
          reason?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "budget_adjustments_project_id_tenant_id_fkey"
            columns: ["project_id", "tenant_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id", "tenant_id"]
          },
        ]
      }
      calendar_closures: {
        Row: {
          created_at: string
          created_by: string | null
          ends_on: string
          id: string
          kind: string
          name: string
          region: string | null
          starts_on: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          ends_on: string
          id?: string
          kind: string
          name: string
          region?: string | null
          starts_on: string
          tenant_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          ends_on?: string
          id?: string
          kind?: string
          name?: string
          region?: string | null
          starts_on?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "calendar_closures_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      cash_balances: {
        Row: {
          amount: number
          balance_date: string
          id: string
          note: string
          recorded_at: string
          recorded_by: string | null
          request_id: string | null
          source: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          balance_date: string
          id?: string
          note?: string
          recorded_at?: string
          recorded_by?: string | null
          request_id?: string | null
          source?: string
          tenant_id: string
        }
        Update: {
          amount?: number
          balance_date?: string
          id?: string
          note?: string
          recorded_at?: string
          recorded_by?: string | null
          request_id?: string | null
          source?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cash_balances_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      cash_outflow_changes: {
        Row: {
          action: string
          changed_at: string
          changed_by: string | null
          id: string
          new_values: Json | null
          old_values: Json | null
          outflow_id: string
          reason: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          changed_at?: string
          changed_by?: string | null
          id?: string
          new_values?: Json | null
          old_values?: Json | null
          outflow_id: string
          reason?: string
          tenant_id: string
        }
        Update: {
          action?: string
          changed_at?: string
          changed_by?: string | null
          id?: string
          new_values?: Json | null
          old_values?: Json | null
          outflow_id?: string
          reason?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cash_outflow_changes_outflow_fk"
            columns: ["tenant_id", "outflow_id"]
            isOneToOne: false
            referencedRelation: "cash_outflows"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "cash_outflow_changes_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      cash_outflows: {
        Row: {
          amount: number
          cancel_reason: string | null
          created_at: string
          created_by: string | null
          description: string
          id: string
          paid_amount: number | null
          paid_on: string | null
          planned_date: string
          request_id: string
          source: string
          status: string
          tenant_id: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          amount: number
          cancel_reason?: string | null
          created_at?: string
          created_by?: string | null
          description: string
          id?: string
          paid_amount?: number | null
          paid_on?: string | null
          planned_date: string
          request_id: string
          source?: string
          status?: string
          tenant_id: string
          updated_at?: string
          version?: number
        }
        Update: {
          amount?: number
          cancel_reason?: string | null
          created_at?: string
          created_by?: string | null
          description?: string
          id?: string
          paid_amount?: number | null
          paid_on?: string | null
          planned_date?: string
          request_id?: string
          source?: string
          status?: string
          tenant_id?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "cash_outflows_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      cash_settings: {
        Row: {
          reserve: number | null
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          reserve?: number | null
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          reserve?: number | null
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "cash_settings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      change_estimates: {
        Row: {
          amount: number
          created_at: string
          created_by: string | null
          note: string
          project_id: string
          record_id: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          created_by?: string | null
          note?: string
          project_id: string
          record_id: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          amount?: number
          created_at?: string
          created_by?: string | null
          note?: string
          project_id?: string
          record_id?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "change_estimates_tenant_id_project_id_fkey"
            columns: ["tenant_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "change_estimates_tenant_id_record_id_fkey"
            columns: ["tenant_id", "record_id"]
            isOneToOne: false
            referencedRelation: "project_records"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      check_in_actions: {
        Row: {
          check_in_id: string
          created_at: string
          created_by: string | null
          description: string
          done: boolean
          done_on: string | null
          due_on: string | null
          employee_id: string
          id: string
          owner: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          check_in_id: string
          created_at?: string
          created_by?: string | null
          description: string
          done?: boolean
          done_on?: string | null
          due_on?: string | null
          employee_id: string
          id?: string
          owner?: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          check_in_id?: string
          created_at?: string
          created_by?: string | null
          description?: string
          done?: boolean
          done_on?: string | null
          due_on?: string | null
          employee_id?: string
          id?: string
          owner?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "check_in_actions_tenant_id_check_in_id_fkey"
            columns: ["tenant_id", "check_in_id"]
            isOneToOne: false
            referencedRelation: "check_ins"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "check_in_actions_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "check_in_actions_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      check_ins: {
        Row: {
          created_at: string
          created_by: string | null
          employee_id: string
          held_on: string | null
          id: string
          meeting_type: string
          notes: string
          scheduled_for: string
          shared_manager_id: string | null
          status: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          employee_id: string
          held_on?: string | null
          id?: string
          meeting_type?: string
          notes?: string
          scheduled_for: string
          shared_manager_id?: string | null
          status?: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          employee_id?: string
          held_on?: string | null
          id?: string
          meeting_type?: string
          notes?: string
          scheduled_for?: string
          shared_manager_id?: string | null
          status?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "check_ins_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "check_ins_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      client_activities: {
        Row: {
          client_id: string
          contact_id: string | null
          created_at: string
          created_by: string | null
          follow_up_action: string
          follow_up_done_at: string | null
          follow_up_done_by: string | null
          follow_up_on: string | null
          follow_up_owner_id: string | null
          id: string
          kind: string
          occurred_on: string
          opportunity_id: string | null
          request_id: string
          summary: string
          tenant_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          client_id: string
          contact_id?: string | null
          created_at?: string
          created_by?: string | null
          follow_up_action?: string
          follow_up_done_at?: string | null
          follow_up_done_by?: string | null
          follow_up_on?: string | null
          follow_up_owner_id?: string | null
          id?: string
          kind: string
          occurred_on: string
          opportunity_id?: string | null
          request_id: string
          summary: string
          tenant_id: string
          version?: number
        }
        Update: {
          client_id?: string
          contact_id?: string | null
          created_at?: string
          created_by?: string | null
          follow_up_action?: string
          follow_up_done_at?: string | null
          follow_up_done_by?: string | null
          follow_up_on?: string | null
          follow_up_owner_id?: string | null
          id?: string
          kind?: string
          occurred_on?: string
          opportunity_id?: string | null
          request_id?: string
          summary?: string
          tenant_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "client_activities_tenant_id_client_id_fkey"
            columns: ["tenant_id", "client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "client_activities_tenant_id_contact_id_fkey"
            columns: ["tenant_id", "contact_id"]
            isOneToOne: false
            referencedRelation: "client_contacts"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "client_activities_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_activities_tenant_id_follow_up_owner_id_fkey"
            columns: ["tenant_id", "follow_up_owner_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "client_activities_tenant_id_opportunity_id_fkey"
            columns: ["tenant_id", "opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      client_approval_events: {
        Row: {
          action: string
          actor_id: string | null
          actor_label: string
          detail: NonNullable<Json>
          id: number
          occurred_at: string
          project_id: string
          review_id: string | null
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          actor_label?: string
          detail?: NonNullable<Json>
          id?: never
          occurred_at?: string
          project_id: string
          review_id?: string | null
          tenant_id: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          actor_label?: string
          detail?: NonNullable<Json>
          id?: never
          occurred_at?: string
          project_id?: string
          review_id?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_approval_events_tenant_id_project_id_fkey"
            columns: ["tenant_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      client_commercial_defaults: {
        Row: {
          client_id: string
          created_at: string
          created_by: string | null
          tenant_id: string
          terms: NonNullable<Json>
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          client_id: string
          created_at?: string
          created_by?: string | null
          tenant_id: string
          terms?: NonNullable<Json>
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          client_id?: string
          created_at?: string
          created_by?: string | null
          tenant_id?: string
          terms?: NonNullable<Json>
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "client_commercial_defaults_tenant_id_client_id_fkey"
            columns: ["tenant_id", "client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      client_contacts: {
        Row: {
          active: boolean
          client_id: string
          created_at: string
          created_by: string | null
          division: string
          email: string | null
          id: string
          name: string
          position: string
          roles: string[]
          telephone: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          client_id: string
          created_at?: string
          created_by?: string | null
          division?: string
          email?: string | null
          id?: string
          name: string
          position?: string
          roles?: string[]
          telephone?: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          active?: boolean
          client_id?: string
          created_at?: string
          created_by?: string | null
          division?: string
          email?: string | null
          id?: string
          name?: string
          position?: string
          roles?: string[]
          telephone?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "client_contacts_tenant_id_client_id_fkey"
            columns: ["tenant_id", "client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      client_field_options: {
        Row: {
          active: boolean
          created_at: string
          created_by: string | null
          field: string
          id: string
          position: number
          tenant_id: string
          updated_at: string
          updated_by: string | null
          value: string
          version: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          field: string
          id?: string
          position?: number
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          value: string
          version?: number
        }
        Update: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          field?: string
          id?: string
          position?: number
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          value?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "client_field_options_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      client_groups: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          name: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "client_groups_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      client_onboarding_events: {
        Row: {
          action: string
          actor_id: string | null
          detail: NonNullable<Json>
          id: string
          occurred_at: string
          onboarding_id: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          detail?: NonNullable<Json>
          id?: string
          occurred_at?: string
          onboarding_id: string
          tenant_id: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          detail?: NonNullable<Json>
          id?: string
          occurred_at?: string
          onboarding_id?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_onboarding_events_tenant_id_onboarding_id_fkey"
            columns: ["tenant_id", "onboarding_id"]
            isOneToOne: false
            referencedRelation: "client_onboardings"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      client_onboarding_submissions: {
        Row: {
          declared_name: string
          id: string
          onboarding_id: string
          sha256: string
          snapshot: NonNullable<Json>
          submission_no: number
          submitted_at: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          declared_name: string
          id?: string
          onboarding_id: string
          sha256: string
          snapshot: NonNullable<Json>
          submission_no: number
          submitted_at?: string
          tenant_id: string
        }
        Update: {
          declared_name?: string
          id?: string
          onboarding_id?: string
          sha256?: string
          snapshot?: NonNullable<Json>
          submission_no?: number
          submitted_at?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_onboarding_submissions_tenant_id_onboarding_id_fkey"
            columns: ["tenant_id", "onboarding_id"]
            isOneToOne: false
            referencedRelation: "client_onboardings"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      client_onboardings: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          client_id: string | null
          correction_note: string
          created_at: string
          created_by: string | null
          expires_at: string | null
          for_opportunity_id: string | null
          id: string
          invitee_company: string
          invitee_email: string
          invitee_name: string
          kind: string
          result: Json | null
          result_client_id: string | null
          result_opportunity_id: string | null
          revoke_reason: string
          status: string
          submission: Json | null
          submission_no: number
          submitted_at: string | null
          tenant_id: string
          token_hash: string | null
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          client_id?: string | null
          correction_note?: string
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          for_opportunity_id?: string | null
          id?: string
          invitee_company: string
          invitee_email: string
          invitee_name: string
          kind: string
          result?: Json | null
          result_client_id?: string | null
          result_opportunity_id?: string | null
          revoke_reason?: string
          status?: string
          submission?: Json | null
          submission_no?: number
          submitted_at?: string | null
          tenant_id: string
          token_hash?: string | null
          updated_at?: string
          version?: number
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          client_id?: string | null
          correction_note?: string
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          for_opportunity_id?: string | null
          id?: string
          invitee_company?: string
          invitee_email?: string
          invitee_name?: string
          kind?: string
          result?: Json | null
          result_client_id?: string | null
          result_opportunity_id?: string | null
          revoke_reason?: string
          status?: string
          submission?: Json | null
          submission_no?: number
          submitted_at?: string | null
          tenant_id?: string
          token_hash?: string | null
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "client_onboardings_tenant_id_client_id_fkey"
            columns: ["tenant_id", "client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "client_onboardings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_onboardings_tenant_id_for_opportunity_id_fkey"
            columns: ["tenant_id", "for_opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "client_onboardings_tenant_id_result_client_id_fkey"
            columns: ["tenant_id", "result_client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "client_onboardings_tenant_id_result_opportunity_id_fkey"
            columns: ["tenant_id", "result_opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      client_profile_changes: {
        Row: {
          client_id: string
          expected_version: number
          id: string
          proposed_group_id: string | null
          proposed_name: string
          proposed_profile: NonNullable<Json>
          reason: string
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          submitted_at: string
          submitted_by: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          client_id: string
          expected_version: number
          id?: string
          proposed_group_id?: string | null
          proposed_name: string
          proposed_profile: NonNullable<Json>
          reason: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          submitted_at?: string
          submitted_by: string
          tenant_id: string
        }
        Update: {
          client_id?: string
          expected_version?: number
          id?: string
          proposed_group_id?: string | null
          proposed_name?: string
          proposed_profile?: NonNullable<Json>
          reason?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          submitted_at?: string
          submitted_by?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "client_profile_changes_tenant_id_client_id_fkey"
            columns: ["tenant_id", "client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "client_profile_changes_tenant_id_proposed_group_id_fkey"
            columns: ["tenant_id", "proposed_group_id"]
            isOneToOne: false
            referencedRelation: "client_groups"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      client_review_items: {
        Row: {
          expense_id: string | null
          id: string
          kind: string
          live: boolean
          review_id: string
          tenant_id: string
          timesheet_line_id: string | null
        }
        ComputedFields: never
        Insert: {
          expense_id?: string | null
          id?: string
          kind: string
          live?: boolean
          review_id: string
          tenant_id: string
          timesheet_line_id?: string | null
        }
        Update: {
          expense_id?: string | null
          id?: string
          kind?: string
          live?: boolean
          review_id?: string
          tenant_id?: string
          timesheet_line_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "client_review_items_expense_id_fkey"
            columns: ["expense_id"]
            isOneToOne: false
            referencedRelation: "expenses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_review_items_tenant_id_review_id_fkey"
            columns: ["tenant_id", "review_id"]
            isOneToOne: false
            referencedRelation: "client_reviews"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "client_review_items_timesheet_line_id_fkey"
            columns: ["timesheet_line_id"]
            isOneToOne: false
            referencedRelation: "timesheet_lines"
            referencedColumns: ["id"]
          },
        ]
      }
      client_reviews: {
        Row: {
          created_at: string
          created_by: string | null
          decided_at: string | null
          decided_name: string | null
          decision_note: string | null
          expense_total: number
          expires_at: string
          id: string
          item_count: number
          manager_note: string
          period_from: string
          period_to: string
          project_id: string
          revoke_reason: string | null
          revoked_at: string | null
          revoked_by: string | null
          snapshot: NonNullable<Json>
          status: string
          tenant_id: string
          token_hash: string
          total_hours: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          decided_at?: string | null
          decided_name?: string | null
          decision_note?: string | null
          expense_total?: number
          expires_at: string
          id?: string
          item_count: number
          manager_note?: string
          period_from: string
          period_to: string
          project_id: string
          revoke_reason?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          snapshot: NonNullable<Json>
          status?: string
          tenant_id: string
          token_hash: string
          total_hours?: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          decided_at?: string | null
          decided_name?: string | null
          decision_note?: string | null
          expense_total?: number
          expires_at?: string
          id?: string
          item_count?: number
          manager_note?: string
          period_from?: string
          period_to?: string
          project_id?: string
          revoke_reason?: string | null
          revoked_at?: string | null
          revoked_by?: string | null
          snapshot?: NonNullable<Json>
          status?: string
          tenant_id?: string
          token_hash?: string
          total_hours?: number
        }
        Relationships: [
          {
            foreignKeyName: "client_reviews_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "client_reviews_tenant_id_project_id_fkey"
            columns: ["tenant_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      clients: {
        Row: {
          active: boolean
          client_reference: string | null
          contact_email: string | null
          contact_name: string | null
          created_at: string
          created_by: string | null
          display_reference: string
          group_id: string | null
          id: string
          name: string
          profile: NonNullable<Json>
          tenant_id: string
          updated_at: string
          updated_by: string | null
          verification_source: string | null
          verified_at: string | null
          verified_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          client_reference?: string | null
          contact_email?: string | null
          contact_name?: string | null
          created_at?: string
          created_by?: string | null
          display_reference?: string
          group_id?: string | null
          id?: string
          name: string
          profile?: NonNullable<Json>
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          verification_source?: string | null
          verified_at?: string | null
          verified_by?: string | null
          version?: number
        }
        Update: {
          active?: boolean
          client_reference?: string | null
          contact_email?: string | null
          contact_name?: string | null
          created_at?: string
          created_by?: string | null
          display_reference?: string
          group_id?: string | null
          id?: string
          name?: string
          profile?: NonNullable<Json>
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          verification_source?: string | null
          verified_at?: string | null
          verified_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "clients_group_tenant_fk"
            columns: ["tenant_id", "group_id"]
            isOneToOne: false
            referencedRelation: "client_groups"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "clients_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      commission_actions: {
        Row: {
          created_at: string
          created_by: string | null
          done_at: string | null
          done_by: string | null
          due_on: string | null
          id: string
          owner_employee_id: string
          project_id: string
          tenant_id: string
          text: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          done_at?: string | null
          done_by?: string | null
          due_on?: string | null
          id?: string
          owner_employee_id: string
          project_id: string
          tenant_id: string
          text: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          done_at?: string | null
          done_by?: string | null
          due_on?: string | null
          id?: string
          owner_employee_id?: string
          project_id?: string
          tenant_id?: string
          text?: string
        }
        Relationships: [
          {
            foreignKeyName: "commission_actions_tenant_id_owner_employee_id_fkey"
            columns: ["tenant_id", "owner_employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "commission_actions_tenant_id_project_id_fkey"
            columns: ["tenant_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      commission_checks: {
        Row: {
          commission_id: string
          done_at: string
          done_by: string | null
          item_key: string
          stage: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          commission_id: string
          done_at?: string
          done_by?: string | null
          item_key: string
          stage: string
          tenant_id: string
        }
        Update: {
          commission_id?: string
          done_at?: string
          done_by?: string | null
          item_key?: string
          stage?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "commission_checks_tenant_id_commission_id_fkey"
            columns: ["tenant_id", "commission_id"]
            isOneToOne: false
            referencedRelation: "commissions"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      commission_closeouts: {
        Row: {
          archived_at: string | null
          benchmark: Json | null
          commercial_closed_at: string | null
          commercial_closed_by: string | null
          commercial_note: string
          debrief: NonNullable<Json>
          feedback_note: string
          feedback_requested_on: string | null
          handover: NonNullable<Json>
          project_id: string
          tenant_id: string
          testimonial: string
          testimonial_note: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          benchmark?: Json | null
          commercial_closed_at?: string | null
          commercial_closed_by?: string | null
          commercial_note?: string
          debrief?: NonNullable<Json>
          feedback_note?: string
          feedback_requested_on?: string | null
          handover?: NonNullable<Json>
          project_id: string
          tenant_id: string
          testimonial?: string
          testimonial_note?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          archived_at?: string | null
          benchmark?: Json | null
          commercial_closed_at?: string | null
          commercial_closed_by?: string | null
          commercial_note?: string
          debrief?: NonNullable<Json>
          feedback_note?: string
          feedback_requested_on?: string | null
          handover?: NonNullable<Json>
          project_id?: string
          tenant_id?: string
          testimonial?: string
          testimonial_note?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "commission_closeouts_tenant_id_project_id_fkey"
            columns: ["tenant_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      commission_events: {
        Row: {
          action: string
          actor_id: string | null
          commission_id: string
          detail: NonNullable<Json>
          from_stage: string | null
          id: string
          occurred_at: string
          reason: string
          tenant_id: string
          to_stage: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          commission_id: string
          detail?: NonNullable<Json>
          from_stage?: string | null
          id?: string
          occurred_at?: string
          reason?: string
          tenant_id: string
          to_stage?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          commission_id?: string
          detail?: NonNullable<Json>
          from_stage?: string | null
          id?: string
          occurred_at?: string
          reason?: string
          tenant_id?: string
          to_stage?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "commission_events_tenant_id_commission_id_fkey"
            columns: ["tenant_id", "commission_id"]
            isOneToOne: false
            referencedRelation: "commissions"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      commission_handovers: {
        Row: {
          answered_at: string | null
          ask_feedback: boolean
          created_at: string
          created_by: string | null
          downloads: number
          expires_at: string
          feedback: Json | null
          files: NonNullable<Json>
          id: string
          opened_at: string | null
          project_id: string
          recipient_name: string
          revoke_reason: string
          revoked_at: string | null
          revoked_by: string | null
          status: string
          tenant_id: string
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          answered_at?: string | null
          ask_feedback?: boolean
          created_at?: string
          created_by?: string | null
          downloads?: number
          expires_at: string
          feedback?: Json | null
          files: NonNullable<Json>
          id?: string
          opened_at?: string | null
          project_id: string
          recipient_name: string
          revoke_reason?: string
          revoked_at?: string | null
          revoked_by?: string | null
          status?: string
          tenant_id: string
          token_hash: string
        }
        Update: {
          answered_at?: string | null
          ask_feedback?: boolean
          created_at?: string
          created_by?: string | null
          downloads?: number
          expires_at?: string
          feedback?: Json | null
          files?: NonNullable<Json>
          id?: string
          opened_at?: string | null
          project_id?: string
          recipient_name?: string
          revoke_reason?: string
          revoked_at?: string | null
          revoked_by?: string | null
          status?: string
          tenant_id?: string
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "commission_handovers_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commission_handovers_tenant_id_project_id_fkey"
            columns: ["tenant_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      commission_launch_acks: {
        Row: {
          acknowledged_at: string
          acknowledged_by: string | null
          employee_id: string
          pack_id: string
          project_id: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          acknowledged_at?: string
          acknowledged_by?: string | null
          employee_id: string
          pack_id: string
          project_id: string
          tenant_id: string
        }
        Update: {
          acknowledged_at?: string
          acknowledged_by?: string | null
          employee_id?: string
          pack_id?: string
          project_id?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "commission_launch_acks_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "commission_launch_acks_tenant_id_pack_id_fkey"
            columns: ["tenant_id", "pack_id"]
            isOneToOne: false
            referencedRelation: "commission_launch_packs"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      commission_launch_packs: {
        Row: {
          content: NonNullable<Json>
          id: string
          issued_at: string
          issued_by: string | null
          project_id: string
          tenant_id: string
          version_no: number
        }
        ComputedFields: never
        Insert: {
          content: NonNullable<Json>
          id?: string
          issued_at?: string
          issued_by?: string | null
          project_id: string
          tenant_id: string
          version_no: number
        }
        Update: {
          content?: NonNullable<Json>
          id?: string
          issued_at?: string
          issued_by?: string | null
          project_id?: string
          tenant_id?: string
          version_no?: number
        }
        Relationships: [
          {
            foreignKeyName: "commission_launch_packs_tenant_id_project_id_fkey"
            columns: ["tenant_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      commission_settings: {
        Row: {
          settings: NonNullable<Json>
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          settings: NonNullable<Json>
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          settings?: NonNullable<Json>
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "commission_settings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      commission_settings_history: {
        Row: {
          changed_at: string
          changed_by: string | null
          id: string
          settings: NonNullable<Json>
          tenant_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          changed_by?: string | null
          id?: string
          settings: NonNullable<Json>
          tenant_id: string
          version: number
        }
        Update: {
          changed_at?: string
          changed_by?: string | null
          id?: string
          settings?: NonNullable<Json>
          tenant_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "commission_settings_history_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      commission_terms: {
        Row: {
          clauses: NonNullable<Json>
          created_at: string
          created_by: string | null
          id: string
          numbering_reviewed_at: string | null
          numbering_reviewed_by: string | null
          source_note: string
          tenant_id: string
          title: string
          version: number
        }
        ComputedFields: never
        Insert: {
          clauses: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          id?: string
          numbering_reviewed_at?: string | null
          numbering_reviewed_by?: string | null
          source_note?: string
          tenant_id: string
          title: string
          version: number
        }
        Update: {
          clauses?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          id?: string
          numbering_reviewed_at?: string | null
          numbering_reviewed_by?: string | null
          source_note?: string
          tenant_id?: string
          title?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "commission_terms_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      commissions: {
        Row: {
          action: string
          action_due: string | null
          action_owner_id: string | null
          created_at: string
          created_by: string | null
          evidence: string
          hold_reason: string
          id: string
          on_hold: boolean
          onboarding_id: string | null
          opportunity_id: string | null
          project_id: string | null
          stage: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          action?: string
          action_due?: string | null
          action_owner_id?: string | null
          created_at?: string
          created_by?: string | null
          evidence?: string
          hold_reason?: string
          id?: string
          on_hold?: boolean
          onboarding_id?: string | null
          opportunity_id?: string | null
          project_id?: string | null
          stage: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          action?: string
          action_due?: string | null
          action_owner_id?: string | null
          created_at?: string
          created_by?: string | null
          evidence?: string
          hold_reason?: string
          id?: string
          on_hold?: boolean
          onboarding_id?: string | null
          opportunity_id?: string | null
          project_id?: string | null
          stage?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "commissions_tenant_id_action_owner_id_fkey"
            columns: ["tenant_id", "action_owner_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "commissions_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commissions_tenant_id_onboarding_id_fkey"
            columns: ["tenant_id", "onboarding_id"]
            isOneToOne: false
            referencedRelation: "client_onboardings"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "commissions_tenant_id_opportunity_id_fkey"
            columns: ["tenant_id", "opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "commissions_tenant_id_project_id_fkey"
            columns: ["tenant_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      comparison_findings: {
        Row: {
          amended_summary: string | null
          category: string
          change_record_id: string | null
          created_at: string
          created_by: string | null
          decision: string
          fingerprint: string
          first_comparison_id: string
          from_revision_id: string
          id: string
          last_seen_comparison_id: string
          location: string
          project_id: string
          record_id: string
          reviewed_at: string | null
          reviewed_by: string | null
          summary: string
          tenant_id: string
          to_revision_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          amended_summary?: string | null
          category: string
          change_record_id?: string | null
          created_at?: string
          created_by?: string | null
          decision?: string
          fingerprint: string
          first_comparison_id: string
          from_revision_id: string
          id?: string
          last_seen_comparison_id: string
          location?: string
          project_id: string
          record_id: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          summary: string
          tenant_id: string
          to_revision_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          amended_summary?: string | null
          category?: string
          change_record_id?: string | null
          created_at?: string
          created_by?: string | null
          decision?: string
          fingerprint?: string
          first_comparison_id?: string
          from_revision_id?: string
          id?: string
          last_seen_comparison_id?: string
          location?: string
          project_id?: string
          record_id?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          summary?: string
          tenant_id?: string
          to_revision_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "comparison_findings_tenant_id_change_record_id_fkey"
            columns: ["tenant_id", "change_record_id"]
            isOneToOne: false
            referencedRelation: "project_records"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "comparison_findings_tenant_id_first_comparison_id_fkey"
            columns: ["tenant_id", "first_comparison_id"]
            isOneToOne: false
            referencedRelation: "drawing_comparisons"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "comparison_findings_tenant_id_last_seen_comparison_id_fkey"
            columns: ["tenant_id", "last_seen_comparison_id"]
            isOneToOne: false
            referencedRelation: "drawing_comparisons"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "comparison_findings_tenant_id_record_id_fkey"
            columns: ["tenant_id", "record_id"]
            isOneToOne: false
            referencedRelation: "project_records"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      crib_cards: {
        Row: {
          card_key: string
          content: NonNullable<Json>
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          card_key: string
          content: NonNullable<Json>
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          card_key?: string
          content?: NonNullable<Json>
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "crib_cards_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      development_goals: {
        Row: {
          created_at: string
          created_by: string | null
          employee_id: string
          id: string
          objective: string
          progress_note: string
          status: string
          success_measure: string
          support_needed: string
          target_on: string | null
          tenant_id: string
          training_record_id: string | null
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          employee_id: string
          id: string
          objective: string
          progress_note?: string
          status?: string
          success_measure?: string
          support_needed?: string
          target_on?: string | null
          tenant_id: string
          training_record_id?: string | null
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          employee_id?: string
          id?: string
          objective?: string
          progress_note?: string
          status?: string
          success_measure?: string
          support_needed?: string
          target_on?: string | null
          tenant_id?: string
          training_record_id?: string | null
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "development_goals_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "development_goals_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "development_goals_training_record_id_fkey"
            columns: ["training_record_id"]
            isOneToOne: false
            referencedRelation: "training_records"
            referencedColumns: ["id"]
          },
        ]
      }
      development_plans: {
        Row: {
          direction: string
          employee_id: string
          next_steps: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          direction?: string
          employee_id: string
          next_steps?: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          direction?: string
          employee_id?: string
          next_steps?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "development_plans_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: true
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "development_plans_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      diary_blocks: {
        Row: {
          author_id: string
          created_at: string
          created_by: string | null
          day: string
          employee_id: string
          end_min: number
          id: string
          note: string
          start_min: number
          tenant_id: string
          title: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          author_id?: string
          created_at?: string
          created_by?: string | null
          day: string
          employee_id: string
          end_min: number
          id?: string
          note?: string
          start_min: number
          tenant_id: string
          title: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          author_id?: string
          created_at?: string
          created_by?: string | null
          day?: string
          employee_id?: string
          end_min?: number
          id?: string
          note?: string
          start_min?: number
          tenant_id?: string
          title?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "diary_blocks_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "diary_blocks_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      diary_day_plans: {
        Row: {
          created_at: string
          created_by: string | null
          day: string
          employee_id: string
          lunch_minutes: number | null
          lunch_start_min: number | null
          start_min: number | null
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
          working: boolean
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          day: string
          employee_id: string
          lunch_minutes?: number | null
          lunch_start_min?: number | null
          start_min?: number | null
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
          working?: boolean
        }
        Update: {
          created_at?: string
          created_by?: string | null
          day?: string
          employee_id?: string
          lunch_minutes?: number | null
          lunch_start_min?: number | null
          start_min?: number | null
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
          working?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "diary_day_plans_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "diary_day_plans_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      diary_entries: {
        Row: {
          author_id: string
          body: string
          created_at: string
          created_by: string | null
          employee_id: string
          entry_date: string
          id: string
          tenant_id: string
          title: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          author_id?: string
          body: string
          created_at?: string
          created_by?: string | null
          employee_id: string
          entry_date: string
          id?: string
          tenant_id: string
          title?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          author_id?: string
          body?: string
          created_at?: string
          created_by?: string | null
          employee_id?: string
          entry_date?: string
          id?: string
          tenant_id?: string
          title?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "diary_entries_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "diary_entries_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      diary_whereabouts: {
        Row: {
          created_at: string
          created_by: string | null
          day: string
          detail: string
          employee_id: string
          place: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          day: string
          detail?: string
          employee_id: string
          place: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          day?: string
          detail?: string
          employee_id?: string
          place?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "diary_whereabouts_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "diary_whereabouts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      drawing_comparisons: {
        Row: {
          error: string | null
          finding_count: number
          from_revision_id: string
          id: string
          model: string
          new_count: number
          project_id: string
          ran_at: string
          ran_by: string | null
          record_id: string
          status: string
          tenant_id: string
          to_revision_id: string
        }
        ComputedFields: never
        Insert: {
          error?: string | null
          finding_count?: number
          from_revision_id: string
          id?: string
          model?: string
          new_count?: number
          project_id: string
          ran_at?: string
          ran_by?: string | null
          record_id: string
          status: string
          tenant_id: string
          to_revision_id: string
        }
        Update: {
          error?: string | null
          finding_count?: number
          from_revision_id?: string
          id?: string
          model?: string
          new_count?: number
          project_id?: string
          ran_at?: string
          ran_by?: string | null
          record_id?: string
          status?: string
          tenant_id?: string
          to_revision_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "drawing_comparisons_tenant_id_from_revision_id_fkey"
            columns: ["tenant_id", "from_revision_id"]
            isOneToOne: false
            referencedRelation: "drawing_revisions"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "drawing_comparisons_tenant_id_record_id_fkey"
            columns: ["tenant_id", "record_id"]
            isOneToOne: false
            referencedRelation: "project_records"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "drawing_comparisons_tenant_id_to_revision_id_fkey"
            columns: ["tenant_id", "to_revision_id"]
            isOneToOne: false
            referencedRelation: "drawing_revisions"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      drawing_register_settings: {
        Row: {
          created_at: string
          created_by: string | null
          digits: number
          project_id: string
          series: string[]
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          digits?: number
          project_id: string
          series?: string[]
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          digits?: number
          project_id?: string
          series?: string[]
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "drawing_register_settings_tenant_id_project_id_fkey"
            columns: ["tenant_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      drawing_revisions: {
        Row: {
          authorised: boolean
          authorised_at: string | null
          authorised_by: string | null
          created_at: string
          created_by: string | null
          file_id: string
          file_version: number
          id: string
          note: string
          project_id: string
          purpose: string
          rank: number
          received_on: string
          record_id: string
          revision: string
          revision_date: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          authorised?: boolean
          authorised_at?: string | null
          authorised_by?: string | null
          created_at?: string
          created_by?: string | null
          file_id: string
          file_version: number
          id?: string
          note?: string
          project_id: string
          purpose?: string
          rank: number
          received_on: string
          record_id: string
          revision: string
          revision_date: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          authorised?: boolean
          authorised_at?: string | null
          authorised_by?: string | null
          created_at?: string
          created_by?: string | null
          file_id?: string
          file_version?: number
          id?: string
          note?: string
          project_id?: string
          purpose?: string
          rank?: number
          received_on?: string
          record_id?: string
          revision?: string
          revision_date?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "drawing_revisions_tenant_id_file_id_fkey"
            columns: ["tenant_id", "file_id"]
            isOneToOne: false
            referencedRelation: "project_files"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "drawing_revisions_tenant_id_project_id_fkey"
            columns: ["tenant_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "drawing_revisions_tenant_id_record_id_fkey"
            columns: ["tenant_id", "record_id"]
            isOneToOne: false
            referencedRelation: "project_records"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      employee_career_profiles: {
        Row: {
          created_at: string
          created_by: string | null
          employee_id: string
          photo_path: string | null
          professional_title: string
          summary: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
          years_experience: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          employee_id: string
          photo_path?: string | null
          professional_title?: string
          summary?: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
          years_experience?: number | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          employee_id?: string
          photo_path?: string | null
          professional_title?: string
          summary?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
          years_experience?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "employee_career_profiles_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: true
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "employee_career_profiles_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      employee_documents: {
        Row: {
          effective_on: string | null
          employee_id: string
          file_name: string
          id: string
          kind: string
          period_end: string | null
          period_start: string | null
          size_bytes: number
          storage_path: string
          tenant_id: string
          title: string
          uploaded_at: string
          uploaded_by: string | null
          void_reason: string
          voided_at: string | null
          voided_by: string | null
        }
        ComputedFields: never
        Insert: {
          effective_on?: string | null
          employee_id: string
          file_name: string
          id: string
          kind: string
          period_end?: string | null
          period_start?: string | null
          size_bytes: number
          storage_path: string
          tenant_id: string
          title?: string
          uploaded_at?: string
          uploaded_by?: string | null
          void_reason?: string
          voided_at?: string | null
          voided_by?: string | null
        }
        Update: {
          effective_on?: string | null
          employee_id?: string
          file_name?: string
          id?: string
          kind?: string
          period_end?: string | null
          period_start?: string | null
          size_bytes?: number
          storage_path?: string
          tenant_id?: string
          title?: string
          uploaded_at?: string
          uploaded_by?: string | null
          void_reason?: string
          voided_at?: string | null
          voided_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "employee_documents_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "employee_documents_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      employee_employment_history: {
        Row: {
          created_at: string
          created_by: string | null
          employee_id: string
          employer: string
          ended_on: string | null
          id: string
          role: string
          started_on: string | null
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          employee_id: string
          employer: string
          ended_on?: string | null
          id?: string
          role?: string
          started_on?: string | null
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          employee_id?: string
          employer?: string
          ended_on?: string | null
          id?: string
          role?: string
          started_on?: string | null
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "employee_employment_history_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "employee_employment_history_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      employee_leave_allowances: {
        Row: {
          annual_days: number
          created_at: string
          created_by: string | null
          employee_id: string
          note: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          annual_days: number
          created_at?: string
          created_by?: string | null
          employee_id: string
          note: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          annual_days?: number
          created_at?: string
          created_by?: string | null
          employee_id?: string
          note?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "employee_leave_allowances_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: true
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "employee_leave_allowances_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      employee_leave_facts: {
        Row: {
          created_at: string
          created_by: string | null
          date_of_birth: string | null
          employee_id: string
          service_start: string | null
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          date_of_birth?: string | null
          employee_id: string
          service_start?: string | null
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          date_of_birth?: string | null
          employee_id?: string
          service_start?: string | null
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "employee_leave_facts_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: true
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "employee_leave_facts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      employee_memberships: {
        Row: {
          body: string
          created_at: string
          created_by: string | null
          employee_id: string
          grade: string
          id: string
          postnominals: string
          renewal_on: string | null
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          created_by?: string | null
          employee_id: string
          grade?: string
          id?: string
          postnominals?: string
          renewal_on?: string | null
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          body?: string
          created_at?: string
          created_by?: string | null
          employee_id?: string
          grade?: string
          id?: string
          postnominals?: string
          renewal_on?: string | null
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "employee_memberships_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "employee_memberships_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      employee_offboarding: {
        Row: {
          closed_at: string | null
          created_at: string
          created_by: string | null
          employee_id: string
          id: string
          items: NonNullable<Json>
          leaving_on: string
          status: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          closed_at?: string | null
          created_at?: string
          created_by?: string | null
          employee_id: string
          id?: string
          items: NonNullable<Json>
          leaving_on: string
          status?: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          closed_at?: string | null
          created_at?: string
          created_by?: string | null
          employee_id?: string
          id?: string
          items?: NonNullable<Json>
          leaving_on?: string
          status?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "employee_offboarding_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "employee_offboarding_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      employee_onboarding_events: {
        Row: {
          action: string
          actor: string | null
          actor_name: string
          created_at: string
          detail: string
          id: string
          plan_id: string
          seq: number
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor?: string | null
          actor_name: string
          created_at?: string
          detail?: string
          id?: string
          plan_id: string
          seq?: never
          tenant_id: string
        }
        Update: {
          action?: string
          actor?: string | null
          actor_name?: string
          created_at?: string
          detail?: string
          id?: string
          plan_id?: string
          seq?: never
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "employee_onboarding_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employee_onboarding_events_tenant_id_plan_id_fkey"
            columns: ["tenant_id", "plan_id"]
            isOneToOne: false
            referencedRelation: "employee_onboarding_plans"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      employee_onboarding_plans: {
        Row: {
          created_at: string
          created_by: string | null
          employee_id: string
          id: string
          probation: boolean
          request_id: string
          start_date: string
          tenant_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          employee_id: string
          id?: string
          probation?: boolean
          request_id: string
          start_date: string
          tenant_id: string
          version?: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          employee_id?: string
          id?: string
          probation?: boolean
          request_id?: string
          start_date?: string
          tenant_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "employee_onboarding_plans_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: true
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "employee_onboarding_plans_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      employee_onboarding_tasks: {
        Row: {
          category: string
          completed_at: string | null
          completed_by: string | null
          completed_by_name: string | null
          created_at: string
          created_by: string | null
          due_on: string
          id: string
          owner: string
          plan_id: string
          removed_at: string | null
          sort: number
          stage: string
          tenant_id: string
          title: string
          version: number
        }
        ComputedFields: never
        Insert: {
          category: string
          completed_at?: string | null
          completed_by?: string | null
          completed_by_name?: string | null
          created_at?: string
          created_by?: string | null
          due_on: string
          id?: string
          owner: string
          plan_id: string
          removed_at?: string | null
          sort?: number
          stage: string
          tenant_id: string
          title: string
          version?: number
        }
        Update: {
          category?: string
          completed_at?: string | null
          completed_by?: string | null
          completed_by_name?: string | null
          created_at?: string
          created_by?: string | null
          due_on?: string
          id?: string
          owner?: string
          plan_id?: string
          removed_at?: string | null
          sort?: number
          stage?: string
          tenant_id?: string
          title?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "employee_onboarding_tasks_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employee_onboarding_tasks_tenant_id_plan_id_fkey"
            columns: ["tenant_id", "plan_id"]
            isOneToOne: false
            referencedRelation: "employee_onboarding_plans"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      employee_pathway_levels: {
        Row: {
          created_at: string
          created_by: string | null
          employee_id: string
          level_id: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          employee_id: string
          level_id: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          employee_id?: string
          level_id?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "employee_pathway_levels_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: true
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "employee_pathway_levels_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employee_pathway_levels_tenant_id_level_id_fkey"
            columns: ["tenant_id", "level_id"]
            isOneToOne: false
            referencedRelation: "pathway_levels"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      employee_private_profiles: {
        Row: {
          created_at: string
          created_by: string | null
          emergency_name: string
          emergency_phone: string
          emergency_relationship: string
          employee_id: string
          home_address: string
          personal_email: string
          personal_phone: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          emergency_name?: string
          emergency_phone?: string
          emergency_relationship?: string
          employee_id: string
          home_address?: string
          personal_email?: string
          personal_phone?: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          emergency_name?: string
          emergency_phone?: string
          emergency_relationship?: string
          employee_id?: string
          home_address?: string
          personal_email?: string
          personal_phone?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "employee_private_profiles_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: true
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "employee_private_profiles_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      employee_probation_decisions: {
        Row: {
          created_at: string
          decided_on: string
          id: string
          next_review_on: string | null
          outcome: string
          plan_id: string
          recorded_by: string | null
          recorded_by_name: string
          request_id: string
          revision: number
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          decided_on: string
          id?: string
          next_review_on?: string | null
          outcome: string
          plan_id: string
          recorded_by?: string | null
          recorded_by_name: string
          request_id: string
          revision: number
          tenant_id: string
        }
        Update: {
          created_at?: string
          decided_on?: string
          id?: string
          next_review_on?: string | null
          outcome?: string
          plan_id?: string
          recorded_by?: string | null
          recorded_by_name?: string
          request_id?: string
          revision?: number
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "employee_probation_decisions_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employee_probation_decisions_tenant_id_plan_id_fkey"
            columns: ["tenant_id", "plan_id"]
            isOneToOne: false
            referencedRelation: "employee_onboarding_plans"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      employee_probation_reviews: {
        Row: {
          created_at: string
          created_by: string | null
          due_on: string
          held_on: string | null
          held_recorded_by: string | null
          held_recorded_by_name: string | null
          id: string
          label: string
          plan_id: string
          removed_at: string | null
          tenant_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          due_on: string
          held_on?: string | null
          held_recorded_by?: string | null
          held_recorded_by_name?: string | null
          id?: string
          label: string
          plan_id: string
          removed_at?: string | null
          tenant_id: string
          version?: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          due_on?: string
          held_on?: string | null
          held_recorded_by?: string | null
          held_recorded_by_name?: string | null
          id?: string
          label?: string
          plan_id?: string
          removed_at?: string | null
          tenant_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "employee_probation_reviews_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employee_probation_reviews_tenant_id_plan_id_fkey"
            columns: ["tenant_id", "plan_id"]
            isOneToOne: false
            referencedRelation: "employee_onboarding_plans"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      employee_project_experience: {
        Row: {
          client: string
          contract_type: string
          created_at: string
          created_by: string | null
          employee_id: string
          ended_on: string | null
          id: string
          name: string
          project_id: string | null
          responsibilities: string
          role: string
          sector: string
          started_on: string | null
          tenant_id: string
          updated_at: string
          updated_by: string | null
          value_gbp: number | null
          version: number
        }
        ComputedFields: never
        Insert: {
          client?: string
          contract_type?: string
          created_at?: string
          created_by?: string | null
          employee_id: string
          ended_on?: string | null
          id?: string
          name?: string
          project_id?: string | null
          responsibilities?: string
          role?: string
          sector?: string
          started_on?: string | null
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          value_gbp?: number | null
          version?: number
        }
        Update: {
          client?: string
          contract_type?: string
          created_at?: string
          created_by?: string | null
          employee_id?: string
          ended_on?: string | null
          id?: string
          name?: string
          project_id?: string | null
          responsibilities?: string
          role?: string
          sector?: string
          started_on?: string | null
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          value_gbp?: number | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "employee_project_experience_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "employee_project_experience_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employee_project_experience_tenant_id_project_id_fkey"
            columns: ["tenant_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      employee_rate_changes: {
        Row: {
          action: string
          changed_at: string
          changed_by: string | null
          employee_id: string
          id: string
          new_values: Json | null
          old_values: Json | null
          rate_id: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          changed_at?: string
          changed_by?: string | null
          employee_id: string
          id?: string
          new_values?: Json | null
          old_values?: Json | null
          rate_id: string
          tenant_id: string
        }
        Update: {
          action?: string
          changed_at?: string
          changed_by?: string | null
          employee_id?: string
          id?: string
          new_values?: Json | null
          old_values?: Json | null
          rate_id?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "employee_rate_changes_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      employee_rates: {
        Row: {
          annual_cost: number | null
          annual_productive_hours: number
          annual_salary: number
          charge_out_rate: number
          created_at: string
          created_by: string | null
          effective_from: string
          employee_id: string
          employer_ni: number
          employer_pension: number
          id: string
          loaded_hourly_rate: number | null
          note: string
          other_costs: number
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          annual_cost?: never
          annual_productive_hours: number
          annual_salary: number
          charge_out_rate: number
          created_at?: string
          created_by?: string | null
          effective_from: string
          employee_id: string
          employer_ni?: number
          employer_pension?: number
          id?: string
          loaded_hourly_rate?: never
          note?: string
          other_costs?: number
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          annual_cost?: never
          annual_productive_hours?: number
          annual_salary?: number
          charge_out_rate?: number
          created_at?: string
          created_by?: string | null
          effective_from?: string
          employee_id?: string
          employer_ni?: number
          employer_pension?: number
          id?: string
          loaded_hourly_rate?: never
          note?: string
          other_costs?: number
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "employee_rates_employee_fk"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "employee_rates_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      employee_skills: {
        Row: {
          category: string
          created_at: string
          created_by: string | null
          employee_id: string
          id: string
          level: number | null
          name: string
          rated_by: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          category: string
          created_at?: string
          created_by?: string | null
          employee_id: string
          id?: string
          level?: number | null
          name: string
          rated_by?: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          category?: string
          created_at?: string
          created_by?: string | null
          employee_id?: string
          id?: string
          level?: number | null
          name?: string
          rated_by?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "employee_skills_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "employee_skills_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      employees: {
        Row: {
          active: boolean
          created_at: string
          created_by: string | null
          email: string | null
          full_name: string
          id: string
          job_title: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
          user_id: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          email?: string | null
          full_name: string
          id?: string
          job_title?: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          user_id?: string | null
          version?: number
        }
        Update: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          email?: string | null
          full_name?: string
          id?: string
          job_title?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          user_id?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "employees_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      expense_events: {
        Row: {
          action: string
          actor_id: string | null
          detail: NonNullable<Json>
          expense_id: string
          id: number
          occurred_at: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          detail?: NonNullable<Json>
          expense_id: string
          id?: never
          occurred_at?: string
          tenant_id: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          detail?: NonNullable<Json>
          expense_id?: string
          id?: never
          occurred_at?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "expense_events_tenant_id_expense_id_fkey"
            columns: ["tenant_id", "expense_id"]
            isOneToOne: false
            referencedRelation: "expenses"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      expense_settings: {
        Row: {
          recharge_rate: number | null
          reimburse_rate: number | null
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          recharge_rate?: number | null
          reimburse_rate?: number | null
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          recharge_rate?: number | null
          reimburse_rate?: number | null
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "expense_settings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      expenses: {
        Row: {
          category: string
          cost_amount: number
          created_at: string
          created_by: string | null
          decided_at: string | null
          decided_by: string | null
          details: string
          employee_id: string
          expense_date: string
          from_place: string
          id: string
          mileage_rate: number | null
          miles: number | null
          paid_by: string
          private_note: string
          project_id: string | null
          receipt_name: string | null
          receipt_path: string | null
          recharge_amount: number | null
          rechargeable: boolean
          reimburse_amount: number
          reimbursed_by: string | null
          reimbursed_on: string | null
          reimbursed_ref: string
          return_reason: string | null
          self_approved: boolean
          status: string
          submitted_at: string | null
          tenant_id: string
          to_place: string
          updated_at: string
          vat_amount: number | null
          version: number
        }
        ComputedFields: never
        Insert: {
          category: string
          cost_amount: number
          created_at?: string
          created_by?: string | null
          decided_at?: string | null
          decided_by?: string | null
          details: string
          employee_id: string
          expense_date: string
          from_place?: string
          id?: string
          mileage_rate?: number | null
          miles?: number | null
          paid_by?: string
          private_note?: string
          project_id?: string | null
          receipt_name?: string | null
          receipt_path?: string | null
          recharge_amount?: number | null
          rechargeable?: boolean
          reimburse_amount?: number
          reimbursed_by?: string | null
          reimbursed_on?: string | null
          reimbursed_ref?: string
          return_reason?: string | null
          self_approved?: boolean
          status?: string
          submitted_at?: string | null
          tenant_id: string
          to_place?: string
          updated_at?: string
          vat_amount?: number | null
          version?: number
        }
        Update: {
          category?: string
          cost_amount?: number
          created_at?: string
          created_by?: string | null
          decided_at?: string | null
          decided_by?: string | null
          details?: string
          employee_id?: string
          expense_date?: string
          from_place?: string
          id?: string
          mileage_rate?: number | null
          miles?: number | null
          paid_by?: string
          private_note?: string
          project_id?: string | null
          receipt_name?: string | null
          receipt_path?: string | null
          recharge_amount?: number | null
          rechargeable?: boolean
          reimburse_amount?: number
          reimbursed_by?: string | null
          reimbursed_on?: string | null
          reimbursed_ref?: string
          return_reason?: string | null
          self_approved?: boolean
          status?: string
          submitted_at?: string | null
          tenant_id?: string
          to_place?: string
          updated_at?: string
          vat_amount?: number | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "expenses_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "expenses_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expenses_tenant_id_project_id_fkey"
            columns: ["tenant_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      fee_charges: {
        Row: {
          achieved_on: string | null
          amount: number
          cancel_reason: string
          created_at: string
          created_by: string | null
          due_on: string | null
          id: string
          kind: string
          label: string
          period_month: string | null
          project_id: string
          request_id: string
          status: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
          variation_id: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          achieved_on?: string | null
          amount: number
          cancel_reason?: string
          created_at?: string
          created_by?: string | null
          due_on?: string | null
          id?: string
          kind: string
          label: string
          period_month?: string | null
          project_id: string
          request_id: string
          status?: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          variation_id?: string | null
          version?: number
        }
        Update: {
          achieved_on?: string | null
          amount?: number
          cancel_reason?: string
          created_at?: string
          created_by?: string | null
          due_on?: string | null
          id?: string
          kind?: string
          label?: string
          period_month?: string | null
          project_id?: string
          request_id?: string
          status?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          variation_id?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "fee_charges_tenant_id_project_id_fkey"
            columns: ["tenant_id", "project_id"]
            isOneToOne: false
            referencedRelation: "project_fee_agreements"
            referencedColumns: ["tenant_id", "project_id"]
          },
          {
            foreignKeyName: "fee_charges_tenant_id_variation_id_fkey"
            columns: ["tenant_id", "variation_id"]
            isOneToOne: false
            referencedRelation: "fee_variations"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      fee_variation_counters: {
        Row: {
          last_number: number
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          last_number: number
          tenant_id: string
        }
        Update: {
          last_number?: number
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fee_variation_counters_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      fee_variation_events: {
        Row: {
          action: string
          actor_id: string | null
          detail: NonNullable<Json>
          id: string
          occurred_at: string
          project_id: string
          tenant_id: string
          variation_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          detail?: NonNullable<Json>
          id?: string
          occurred_at?: string
          project_id: string
          tenant_id: string
          variation_id: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          detail?: NonNullable<Json>
          id?: string
          occurred_at?: string
          project_id?: string
          tenant_id?: string
          variation_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fee_variation_events_tenant_id_variation_id_fkey"
            columns: ["tenant_id", "variation_id"]
            isOneToOne: false
            referencedRelation: "fee_variations"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      fee_variations: {
        Row: {
          approved_hours: number | null
          approved_price: number | null
          authoriser: string
          budget_adjustment_id: string | null
          change_record_id: string | null
          created_at: string
          created_by: string | null
          decided_at: string | null
          decided_by: string | null
          decided_on: string | null
          decision_note: string
          decision_request_id: string | null
          evidence_reference: string
          extra_hours: number | null
          id: string
          price: number | null
          programme_days: number | null
          programme_impact: string
          project_id: string
          reference: string
          request_details: string
          request_id: string
          requested_by: string
          requested_on: string | null
          status: string
          submitted_on: string | null
          submitted_to: string
          tenant_id: string
          title: string
          updated_at: string
          updated_by: string | null
          valid_until: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          approved_hours?: number | null
          approved_price?: number | null
          authoriser?: string
          budget_adjustment_id?: string | null
          change_record_id?: string | null
          created_at?: string
          created_by?: string | null
          decided_at?: string | null
          decided_by?: string | null
          decided_on?: string | null
          decision_note?: string
          decision_request_id?: string | null
          evidence_reference?: string
          extra_hours?: number | null
          id?: string
          price?: number | null
          programme_days?: number | null
          programme_impact?: string
          project_id: string
          reference: string
          request_details?: string
          request_id: string
          requested_by?: string
          requested_on?: string | null
          status?: string
          submitted_on?: string | null
          submitted_to?: string
          tenant_id: string
          title: string
          updated_at?: string
          updated_by?: string | null
          valid_until?: string | null
          version?: number
        }
        Update: {
          approved_hours?: number | null
          approved_price?: number | null
          authoriser?: string
          budget_adjustment_id?: string | null
          change_record_id?: string | null
          created_at?: string
          created_by?: string | null
          decided_at?: string | null
          decided_by?: string | null
          decided_on?: string | null
          decision_note?: string
          decision_request_id?: string | null
          evidence_reference?: string
          extra_hours?: number | null
          id?: string
          price?: number | null
          programme_days?: number | null
          programme_impact?: string
          project_id?: string
          reference?: string
          request_details?: string
          request_id?: string
          requested_by?: string
          requested_on?: string | null
          status?: string
          submitted_on?: string | null
          submitted_to?: string
          tenant_id?: string
          title?: string
          updated_at?: string
          updated_by?: string | null
          valid_until?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "fee_variations_tenant_id_change_record_id_fkey"
            columns: ["tenant_id", "change_record_id"]
            isOneToOne: false
            referencedRelation: "project_records"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "fee_variations_tenant_id_project_id_fkey"
            columns: ["tenant_id", "project_id"]
            isOneToOne: false
            referencedRelation: "project_fee_agreements"
            referencedColumns: ["tenant_id", "project_id"]
          },
        ]
      }
      final_invoices: {
        Row: {
          cancel_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          client_id: string
          draft_id: string
          due_date: string
          generated_at: string
          generated_by: string | null
          gross: number
          id: string
          invoice_number: string
          issue_date: string
          issued_at: string | null
          issued_by: string | null
          issued_invoice_id: string | null
          net: number
          number_prefix: string
          number_seq: number
          request_id: string
          snapshot: NonNullable<Json>
          snapshot_sha256: string
          tenant_id: string
          vat: number
          vat_rate: number
        }
        ComputedFields: never
        Insert: {
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          client_id: string
          draft_id: string
          due_date: string
          generated_at?: string
          generated_by?: string | null
          gross: number
          id?: string
          invoice_number: string
          issue_date: string
          issued_at?: string | null
          issued_by?: string | null
          issued_invoice_id?: string | null
          net: number
          number_prefix: string
          number_seq: number
          request_id: string
          snapshot: NonNullable<Json>
          snapshot_sha256: string
          tenant_id: string
          vat: number
          vat_rate: number
        }
        Update: {
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          client_id?: string
          draft_id?: string
          due_date?: string
          generated_at?: string
          generated_by?: string | null
          gross?: number
          id?: string
          invoice_number?: string
          issue_date?: string
          issued_at?: string | null
          issued_by?: string | null
          issued_invoice_id?: string | null
          net?: number
          number_prefix?: string
          number_seq?: number
          request_id?: string
          snapshot?: NonNullable<Json>
          snapshot_sha256?: string
          tenant_id?: string
          vat?: number
          vat_rate?: number
        }
        Relationships: [
          {
            foreignKeyName: "final_invoices_client_fk"
            columns: ["tenant_id", "client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "final_invoices_draft_fk"
            columns: ["tenant_id", "draft_id"]
            isOneToOne: false
            referencedRelation: "invoice_drafts"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "final_invoices_issued_fk"
            columns: ["tenant_id", "issued_invoice_id"]
            isOneToOne: false
            referencedRelation: "issued_invoice_balances"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "final_invoices_issued_fk"
            columns: ["tenant_id", "issued_invoice_id"]
            isOneToOne: false
            referencedRelation: "issued_invoices"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "final_invoices_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      finance_month_cost_changes: {
        Row: {
          action: string
          changed_at: string
          changed_by: string | null
          id: string
          month: string
          new_values: Json | null
          old_values: Json | null
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          changed_at?: string
          changed_by?: string | null
          id?: string
          month: string
          new_values?: Json | null
          old_values?: Json | null
          tenant_id: string
        }
        Update: {
          action?: string
          changed_at?: string
          changed_by?: string | null
          id?: string
          month?: string
          new_values?: Json | null
          old_values?: Json | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "finance_month_cost_changes_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      finance_month_costs: {
        Row: {
          created_at: string
          created_by: string | null
          month: string
          note: string
          other_expenses: number | null
          overheads: number | null
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          month: string
          note?: string
          other_expenses?: number | null
          overheads?: number | null
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          month?: string
          note?: string
          other_expenses?: number | null
          overheads?: number | null
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "finance_month_costs_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      finance_warning_settings: {
        Row: {
          limit_percent: number
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
          warn_percent: number
          watch_percent: number
        }
        ComputedFields: never
        Insert: {
          limit_percent?: number
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
          warn_percent?: number
          watch_percent?: number
        }
        Update: {
          limit_percent?: number
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
          warn_percent?: number
          watch_percent?: number
        }
        Relationships: [
          {
            foreignKeyName: "finance_warning_settings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      forum_replies: {
        Row: {
          author_name: string
          author_user_id: string
          body: string
          created_at: string
          edited_at: string | null
          id: string
          tenant_id: string
          topic_id: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          author_name: string
          author_user_id: string
          body: string
          created_at?: string
          edited_at?: string | null
          id?: string
          tenant_id: string
          topic_id: string
          updated_at?: string
          version?: number
        }
        Update: {
          author_name?: string
          author_user_id?: string
          body?: string
          created_at?: string
          edited_at?: string | null
          id?: string
          tenant_id?: string
          topic_id?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "forum_replies_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "forum_replies_tenant_id_topic_id_fkey"
            columns: ["tenant_id", "topic_id"]
            isOneToOne: false
            referencedRelation: "forum_topics"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      forum_topics: {
        Row: {
          author_name: string
          author_user_id: string
          body: string
          category: string
          created_at: string
          edited_at: string | null
          id: string
          last_activity_at: string
          reply_count: number
          search_text: string | null
          tenant_id: string
          title: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          author_name: string
          author_user_id: string
          body: string
          category: string
          created_at?: string
          edited_at?: string | null
          id?: string
          last_activity_at?: string
          reply_count?: number
          search_text?: never
          tenant_id: string
          title: string
          updated_at?: string
          version?: number
        }
        Update: {
          author_name?: string
          author_user_id?: string
          body?: string
          category?: string
          created_at?: string
          edited_at?: string | null
          id?: string
          last_activity_at?: string
          reply_count?: number
          search_text?: never
          tenant_id?: string
          title?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "forum_topics_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      hr_document_assignments: {
        Row: {
          acknowledged_at: string | null
          acknowledged_by: string | null
          assigned_at: string
          assigned_by: string | null
          employee_id: string
          id: string
          tenant_id: string
          version_id: string
        }
        ComputedFields: never
        Insert: {
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          assigned_at?: string
          assigned_by?: string | null
          employee_id: string
          id?: string
          tenant_id: string
          version_id: string
        }
        Update: {
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          assigned_at?: string
          assigned_by?: string | null
          employee_id?: string
          id?: string
          tenant_id?: string
          version_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "hr_document_assignments_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "hr_document_assignments_tenant_id_version_id_fkey"
            columns: ["tenant_id", "version_id"]
            isOneToOne: false
            referencedRelation: "hr_document_versions"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      hr_document_versions: {
        Row: {
          acknowledge_by: string | null
          document_id: string
          employee_document_id: string | null
          file_name: string
          id: string
          issued_at: string
          issued_by: string | null
          issued_by_name: string
          request_id: string
          review_on: string | null
          size_bytes: number
          storage_path: string | null
          tenant_id: string
          version_label: string
          version_no: number
        }
        ComputedFields: never
        Insert: {
          acknowledge_by?: string | null
          document_id: string
          employee_document_id?: string | null
          file_name: string
          id: string
          issued_at?: string
          issued_by?: string | null
          issued_by_name?: string
          request_id: string
          review_on?: string | null
          size_bytes: number
          storage_path?: string | null
          tenant_id: string
          version_label: string
          version_no: number
        }
        Update: {
          acknowledge_by?: string | null
          document_id?: string
          employee_document_id?: string | null
          file_name?: string
          id?: string
          issued_at?: string
          issued_by?: string | null
          issued_by_name?: string
          request_id?: string
          review_on?: string | null
          size_bytes?: number
          storage_path?: string | null
          tenant_id?: string
          version_label?: string
          version_no?: number
        }
        Relationships: [
          {
            foreignKeyName: "hr_document_versions_employee_document_id_fkey"
            columns: ["employee_document_id"]
            isOneToOne: true
            referencedRelation: "employee_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hr_document_versions_tenant_id_document_id_fkey"
            columns: ["tenant_id", "document_id"]
            isOneToOne: false
            referencedRelation: "hr_documents"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      hr_documents: {
        Row: {
          created_at: string
          created_by: string | null
          employee_id: string | null
          id: string
          kind: string
          tenant_id: string
          title: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          employee_id?: string | null
          id: string
          kind: string
          tenant_id: string
          title: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          employee_id?: string | null
          id?: string
          kind?: string
          tenant_id?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "hr_documents_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "hr_documents_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      internal_allocations: {
        Row: {
          activity: string
          allocation_date: string
          client_request_id: string | null
          created_at: string
          created_by: string | null
          employee_id: string
          hours: number
          id: string
          needs_review: boolean
          note: string | null
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          activity: string
          allocation_date: string
          client_request_id?: string | null
          created_at?: string
          created_by?: string | null
          employee_id: string
          hours: number
          id?: string
          needs_review?: boolean
          note?: string | null
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          activity?: string
          allocation_date?: string
          client_request_id?: string | null
          created_at?: string
          created_by?: string | null
          employee_id?: string
          hours?: number
          id?: string
          needs_review?: boolean
          note?: string | null
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "internal_allocations_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "internal_allocations_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_batches: {
        Row: {
          created_at: string
          created_by: string | null
          draft_count: number
          id: string
          request_id: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          draft_count?: number
          id?: string
          request_id: string
          tenant_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          draft_count?: number
          id?: string
          request_id?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoice_batches_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_draft_charges: {
        Row: {
          active: boolean
          amount: number
          charge_id: string
          created_at: string
          draft_id: string
          id: string
          kind: string
          label: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          amount: number
          charge_id: string
          created_at?: string
          draft_id: string
          id?: string
          kind: string
          label: string
          tenant_id: string
        }
        Update: {
          active?: boolean
          amount?: number
          charge_id?: string
          created_at?: string
          draft_id?: string
          id?: string
          kind?: string
          label?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoice_draft_charges_tenant_id_charge_id_fkey"
            columns: ["tenant_id", "charge_id"]
            isOneToOne: false
            referencedRelation: "fee_charges"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "invoice_draft_charges_tenant_id_draft_id_fkey"
            columns: ["tenant_id", "draft_id"]
            isOneToOne: false
            referencedRelation: "invoice_drafts"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      invoice_draft_counters: {
        Row: {
          last_number: number
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          last_number?: number
          tenant_id: string
        }
        Update: {
          last_number?: number
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoice_draft_counters_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_draft_events: {
        Row: {
          action: string
          actor_id: string | null
          draft_id: string
          id: string
          occurred_at: string
          reason: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          draft_id: string
          id?: string
          occurred_at?: string
          reason?: string
          tenant_id: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          draft_id?: string
          id?: string
          occurred_at?: string
          reason?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoice_draft_events_draft_fk"
            columns: ["tenant_id", "draft_id"]
            isOneToOne: false
            referencedRelation: "invoice_drafts"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "invoice_draft_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_draft_expenses: {
        Row: {
          active: boolean
          amount: number
          category: string
          created_at: string
          details: string
          draft_id: string
          expense_date: string
          expense_id: string
          id: string
          person: string
          receipt_path: string | null
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          amount: number
          category: string
          created_at?: string
          details: string
          draft_id: string
          expense_date: string
          expense_id: string
          id?: string
          person: string
          receipt_path?: string | null
          tenant_id: string
        }
        Update: {
          active?: boolean
          amount?: number
          category?: string
          created_at?: string
          details?: string
          draft_id?: string
          expense_date?: string
          expense_id?: string
          id?: string
          person?: string
          receipt_path?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoice_draft_expenses_expense_id_fkey"
            columns: ["expense_id"]
            isOneToOne: false
            referencedRelation: "expenses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoice_draft_expenses_tenant_id_draft_id_fkey"
            columns: ["tenant_id", "draft_id"]
            isOneToOne: false
            referencedRelation: "invoice_drafts"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      invoice_draft_exports: {
        Row: {
          account_code: string
          draft_id: string
          draft_version: number
          exported_at: string
          exported_by: string | null
          id: string
          reference: string
          repeat: boolean
          row_count: number
          tax_type: string
          tenant_id: string
          total_value: number
          xero_contact_name: string
          xero_invoice_number: string
        }
        ComputedFields: never
        Insert: {
          account_code: string
          draft_id: string
          draft_version: number
          exported_at?: string
          exported_by?: string | null
          id?: string
          reference?: string
          repeat?: boolean
          row_count: number
          tax_type: string
          tenant_id: string
          total_value: number
          xero_contact_name: string
          xero_invoice_number: string
        }
        Update: {
          account_code?: string
          draft_id?: string
          draft_version?: number
          exported_at?: string
          exported_by?: string | null
          id?: string
          reference?: string
          repeat?: boolean
          row_count?: number
          tax_type?: string
          tenant_id?: string
          total_value?: number
          xero_contact_name?: string
          xero_invoice_number?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoice_draft_exports_draft_fk"
            columns: ["tenant_id", "draft_id"]
            isOneToOne: false
            referencedRelation: "invoice_drafts"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "invoice_draft_exports_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_draft_lines: {
        Row: {
          active: boolean
          created_at: string
          day_rate: number | null
          draft_id: string
          employee_id: string
          employee_name: string
          hours: number
          hours_per_day: number | null
          id: string
          narrative: string
          rate: number
          rate_basis: string
          rate_overridden: boolean
          standard_rate: number | null
          tenant_id: string
          timesheet_line_id: string
          value: number
          work_date: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          day_rate?: number | null
          draft_id: string
          employee_id: string
          employee_name: string
          hours: number
          hours_per_day?: number | null
          id?: string
          narrative?: string
          rate: number
          rate_basis?: string
          rate_overridden?: boolean
          standard_rate?: number | null
          tenant_id: string
          timesheet_line_id: string
          value: number
          work_date: string
        }
        Update: {
          active?: boolean
          created_at?: string
          day_rate?: number | null
          draft_id?: string
          employee_id?: string
          employee_name?: string
          hours?: number
          hours_per_day?: number | null
          id?: string
          narrative?: string
          rate?: number
          rate_basis?: string
          rate_overridden?: boolean
          standard_rate?: number | null
          tenant_id?: string
          timesheet_line_id?: string
          value?: number
          work_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoice_draft_lines_draft_fk"
            columns: ["tenant_id", "draft_id"]
            isOneToOne: false
            referencedRelation: "invoice_drafts"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "invoice_draft_lines_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_drafts: {
        Row: {
          batch_id: string | null
          client_id: string
          client_name: string
          created_at: string
          created_by: string | null
          due_date: string
          expense_total: number
          fee_total: number
          id: string
          invoice_date: string
          line_count: number
          note: string
          period_from: string
          period_to: string
          po_reference: string
          project_id: string
          project_name: string
          project_reference: string
          reference: string
          request_id: string
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          tenant_id: string
          total_hours: number
          total_value: number
          updated_at: string
          vat_rate: number | null
          version: number
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
        }
        ComputedFields: never
        Insert: {
          batch_id?: string | null
          client_id: string
          client_name: string
          created_at?: string
          created_by?: string | null
          due_date: string
          expense_total?: number
          fee_total?: number
          id?: string
          invoice_date: string
          line_count?: number
          note?: string
          period_from: string
          period_to: string
          po_reference?: string
          project_id: string
          project_name: string
          project_reference: string
          reference: string
          request_id: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          tenant_id: string
          total_hours?: number
          total_value?: number
          updated_at?: string
          vat_rate?: number | null
          version?: number
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Update: {
          batch_id?: string | null
          client_id?: string
          client_name?: string
          created_at?: string
          created_by?: string | null
          due_date?: string
          expense_total?: number
          fee_total?: number
          id?: string
          invoice_date?: string
          line_count?: number
          note?: string
          period_from?: string
          period_to?: string
          po_reference?: string
          project_id?: string
          project_name?: string
          project_reference?: string
          reference?: string
          request_id?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          tenant_id?: string
          total_hours?: number
          total_value?: number
          updated_at?: string
          vat_rate?: number | null
          version?: number
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "invoice_drafts_client_fk"
            columns: ["tenant_id", "client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "invoice_drafts_project_fk"
            columns: ["tenant_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "invoice_drafts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_receipts: {
        Row: {
          amount: number
          external_id: string | null
          id: string
          invoice_id: string
          note: string
          received_on: string
          recorded_at: string
          recorded_by: string | null
          request_id: string
          reverses_id: string | null
          source: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          external_id?: string | null
          id?: string
          invoice_id: string
          note?: string
          received_on: string
          recorded_at?: string
          recorded_by?: string | null
          request_id: string
          reverses_id?: string | null
          source?: string
          tenant_id: string
        }
        Update: {
          amount?: number
          external_id?: string | null
          id?: string
          invoice_id?: string
          note?: string
          received_on?: string
          recorded_at?: string
          recorded_by?: string | null
          request_id?: string
          reverses_id?: string | null
          source?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoice_receipts_invoice_fk"
            columns: ["tenant_id", "invoice_id"]
            isOneToOne: false
            referencedRelation: "issued_invoice_balances"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "invoice_receipts_invoice_fk"
            columns: ["tenant_id", "invoice_id"]
            isOneToOne: false
            referencedRelation: "issued_invoices"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "invoice_receipts_reverses_id_fkey"
            columns: ["reverses_id"]
            isOneToOne: false
            referencedRelation: "invoice_receipts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoice_receipts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_settings: {
        Row: {
          address: string
          company_number: string
          legal_name: string
          next_number: number
          number_prefix: string
          numbering_confirmed_at: string | null
          numbering_confirmed_by: string | null
          payment_details: string
          tenant_id: string
          terms: string
          updated_at: string
          updated_by: string | null
          vat_number: string
          version: number
        }
        ComputedFields: never
        Insert: {
          address?: string
          company_number?: string
          legal_name?: string
          next_number?: number
          number_prefix?: string
          numbering_confirmed_at?: string | null
          numbering_confirmed_by?: string | null
          payment_details?: string
          tenant_id: string
          terms?: string
          updated_at?: string
          updated_by?: string | null
          vat_number?: string
          version?: number
        }
        Update: {
          address?: string
          company_number?: string
          legal_name?: string
          next_number?: number
          number_prefix?: string
          numbering_confirmed_at?: string | null
          numbering_confirmed_by?: string | null
          payment_details?: string
          tenant_id?: string
          terms?: string
          updated_at?: string
          updated_by?: string | null
          vat_number?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "invoice_settings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      issued_invoice_events: {
        Row: {
          action: string
          actor_id: string | null
          amount: number | null
          detail: string
          id: string
          invoice_id: string
          occurred_at: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          amount?: number | null
          detail?: string
          id?: string
          invoice_id: string
          occurred_at?: string
          tenant_id: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          amount?: number | null
          detail?: string
          id?: string
          invoice_id?: string
          occurred_at?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "issued_invoice_events_invoice_fk"
            columns: ["tenant_id", "invoice_id"]
            isOneToOne: false
            referencedRelation: "issued_invoice_balances"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "issued_invoice_events_invoice_fk"
            columns: ["tenant_id", "invoice_id"]
            isOneToOne: false
            referencedRelation: "issued_invoices"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "issued_invoice_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      issued_invoices: {
        Row: {
          cancel_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          client_id: string
          client_name: string
          created_at: string
          created_by: string | null
          currency: string
          draft_id: string | null
          due_date: string
          expected_date: string | null
          external_id: string | null
          follow_up_note: string
          gross_total: number
          id: string
          invoice_number: string
          issue_date: string
          note: string
          request_id: string
          source: string
          tenant_id: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          client_id: string
          client_name: string
          created_at?: string
          created_by?: string | null
          currency?: string
          draft_id?: string | null
          due_date: string
          expected_date?: string | null
          external_id?: string | null
          follow_up_note?: string
          gross_total: number
          id?: string
          invoice_number: string
          issue_date: string
          note?: string
          request_id: string
          source?: string
          tenant_id: string
          updated_at?: string
          version?: number
        }
        Update: {
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          client_id?: string
          client_name?: string
          created_at?: string
          created_by?: string | null
          currency?: string
          draft_id?: string | null
          due_date?: string
          expected_date?: string | null
          external_id?: string | null
          follow_up_note?: string
          gross_total?: number
          id?: string
          invoice_number?: string
          issue_date?: string
          note?: string
          request_id?: string
          source?: string
          tenant_id?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "issued_invoices_client_fk"
            columns: ["tenant_id", "client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "issued_invoices_draft_fk"
            columns: ["tenant_id", "draft_id"]
            isOneToOne: false
            referencedRelation: "invoice_drafts"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "issued_invoices_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      leave_checklists: {
        Row: {
          created_at: string
          created_by: string | null
          employee_id: string
          handover_to: string
          items: NonNullable<Json>
          request_id: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          employee_id: string
          handover_to?: string
          items?: NonNullable<Json>
          request_id: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          employee_id?: string
          handover_to?: string
          items?: NonNullable<Json>
          request_id?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "leave_checklists_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "leave_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leave_checklists_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "leave_checklists_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      leave_periods: {
        Row: {
          created_at: string
          created_by: string | null
          days_source: string | null
          employee_id: string
          ends_on: string
          entitlement_days: number | null
          entitlement_hours: number
          id: string
          note: string
          starts_on: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          days_source?: string | null
          employee_id: string
          ends_on: string
          entitlement_days?: number | null
          entitlement_hours: number
          id?: string
          note?: string
          starts_on: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          days_source?: string | null
          employee_id?: string
          ends_on?: string
          entitlement_days?: number | null
          entitlement_hours?: number
          id?: string
          note?: string
          starts_on?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "leave_periods_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "leave_periods_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      leave_policy_documents: {
        Row: {
          body: string
          created_at: string
          created_by: string | null
          id: string
          pdf_name: string | null
          pdf_path: string | null
          pdf_size: number | null
          released_at: string | null
          released_by: string | null
          released_by_name: string
          status: string
          tenant_id: string
          title: string
          updated_at: string
          updated_by: string | null
          version: number
          version_no: number
        }
        ComputedFields: never
        Insert: {
          body?: string
          created_at?: string
          created_by?: string | null
          id?: string
          pdf_name?: string | null
          pdf_path?: string | null
          pdf_size?: number | null
          released_at?: string | null
          released_by?: string | null
          released_by_name?: string
          status?: string
          tenant_id: string
          title: string
          updated_at?: string
          updated_by?: string | null
          version?: number
          version_no: number
        }
        Update: {
          body?: string
          created_at?: string
          created_by?: string | null
          id?: string
          pdf_name?: string | null
          pdf_path?: string | null
          pdf_size?: number | null
          released_at?: string | null
          released_by?: string | null
          released_by_name?: string
          status?: string
          tenant_id?: string
          title?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
          version_no?: number
        }
        Relationships: [
          {
            foreignKeyName: "leave_policy_documents_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      leave_requests: {
        Row: {
          birthday_on: string | null
          client_request_id: string | null
          created_at: string
          created_by: string | null
          day_hours: NonNullable<Json>
          days: number | null
          decided_at: string | null
          decided_by: string | null
          decision_note: string
          employee_id: string
          ends_on: string
          first_part: string
          hours: number
          id: string
          last_part: string
          leave_type: string
          note: string
          on_behalf: boolean
          period_id: string
          requested_at: string
          requested_by: string | null
          starts_on: string
          status: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          birthday_on?: string | null
          client_request_id?: string | null
          created_at?: string
          created_by?: string | null
          day_hours?: NonNullable<Json>
          days?: number | null
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string
          employee_id: string
          ends_on: string
          first_part?: string
          hours: number
          id?: string
          last_part?: string
          leave_type?: string
          note?: string
          on_behalf?: boolean
          period_id: string
          requested_at?: string
          requested_by?: string | null
          starts_on: string
          status?: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          birthday_on?: string | null
          client_request_id?: string | null
          created_at?: string
          created_by?: string | null
          day_hours?: NonNullable<Json>
          days?: number | null
          decided_at?: string | null
          decided_by?: string | null
          decision_note?: string
          employee_id?: string
          ends_on?: string
          first_part?: string
          hours?: number
          id?: string
          last_part?: string
          leave_type?: string
          note?: string
          on_behalf?: boolean
          period_id?: string
          requested_at?: string
          requested_by?: string | null
          starts_on?: string
          status?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "leave_requests_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "leave_requests_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leave_requests_tenant_id_period_id_fkey"
            columns: ["tenant_id", "period_id"]
            isOneToOne: false
            referencedRelation: "leave_periods"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      library_access: {
        Row: {
          document_id: string
          id: string
          role: Database["public"]["Enums"]["tenant_role"] | null
          tenant_id: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          document_id: string
          id?: string
          role?: Database["public"]["Enums"]["tenant_role"] | null
          tenant_id: string
          user_id?: string | null
        }
        Update: {
          document_id?: string
          id?: string
          role?: Database["public"]["Enums"]["tenant_role"] | null
          tenant_id?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "library_access_tenant_id_document_id_fkey"
            columns: ["tenant_id", "document_id"]
            isOneToOne: false
            referencedRelation: "library_documents"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      library_acknowledgements: {
        Row: {
          acknowledged_at: string
          revision_id: string
          tenant_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          acknowledged_at?: string
          revision_id: string
          tenant_id: string
          user_id: string
        }
        Update: {
          acknowledged_at?: string
          revision_id?: string
          tenant_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "library_acknowledgements_tenant_id_revision_id_fkey"
            columns: ["tenant_id", "revision_id"]
            isOneToOne: false
            referencedRelation: "library_revisions"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      library_distribution: {
        Row: {
          document_id: string
          tenant_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          document_id: string
          tenant_id: string
          user_id: string
        }
        Update: {
          document_id?: string
          tenant_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "library_distribution_tenant_id_document_id_fkey"
            columns: ["tenant_id", "document_id"]
            isOneToOne: false
            referencedRelation: "library_documents"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      library_documents: {
        Row: {
          approver_id: string | null
          author_id: string
          classification: string
          client_request_id: string | null
          created_at: string
          created_by: string
          current_revision_id: string | null
          id: string
          owner_id: string
          reference: string
          retention_review_on: string | null
          review_due: string | null
          reviewer_id: string | null
          source: NonNullable<Json>
          state: string
          state_note: string
          tags: NonNullable<Json>
          tenant_id: string
          title: string
          type_id: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          approver_id?: string | null
          author_id: string
          classification?: string
          client_request_id?: string | null
          created_at?: string
          created_by: string
          current_revision_id?: string | null
          id?: string
          owner_id: string
          reference: string
          retention_review_on?: string | null
          review_due?: string | null
          reviewer_id?: string | null
          source?: NonNullable<Json>
          state?: string
          state_note?: string
          tags?: NonNullable<Json>
          tenant_id: string
          title: string
          type_id: string
          updated_at?: string
          version?: number
        }
        Update: {
          approver_id?: string | null
          author_id?: string
          classification?: string
          client_request_id?: string | null
          created_at?: string
          created_by?: string
          current_revision_id?: string | null
          id?: string
          owner_id?: string
          reference?: string
          retention_review_on?: string | null
          review_due?: string | null
          reviewer_id?: string | null
          source?: NonNullable<Json>
          state?: string
          state_note?: string
          tags?: NonNullable<Json>
          tenant_id?: string
          title?: string
          type_id?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "library_documents_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "library_documents_tenant_id_type_id_fkey"
            columns: ["tenant_id", "type_id"]
            isOneToOne: false
            referencedRelation: "library_types"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      library_events: {
        Row: {
          action: string
          actor_id: string | null
          actor_name: string
          at: string
          detail: NonNullable<Json>
          document_id: string | null
          id: number
          revision_id: string | null
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          actor_name?: string
          at?: string
          detail?: NonNullable<Json>
          document_id?: string | null
          id?: never
          revision_id?: string | null
          tenant_id: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          actor_name?: string
          at?: string
          detail?: NonNullable<Json>
          document_id?: string | null
          id?: never
          revision_id?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "library_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      library_revisions: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          change_description: string
          content: NonNullable<Json>
          content_hash: string | null
          created_at: string
          created_by: string
          document_id: string
          file_name: string | null
          file_path: string | null
          file_size: number | null
          id: string
          issued_on: string | null
          published_at: string | null
          published_by: string | null
          rev_no: number
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          submitted_at: string | null
          submitted_by: string | null
          tenant_id: string
          title: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          change_description?: string
          content?: NonNullable<Json>
          content_hash?: string | null
          created_at?: string
          created_by: string
          document_id: string
          file_name?: string | null
          file_path?: string | null
          file_size?: number | null
          id?: string
          issued_on?: string | null
          published_at?: string | null
          published_by?: string | null
          rev_no: number
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          submitted_at?: string | null
          submitted_by?: string | null
          tenant_id: string
          title: string
          updated_at?: string
          version?: number
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          change_description?: string
          content?: NonNullable<Json>
          content_hash?: string | null
          created_at?: string
          created_by?: string
          document_id?: string
          file_name?: string | null
          file_path?: string | null
          file_size?: number | null
          id?: string
          issued_on?: string | null
          published_at?: string | null
          published_by?: string | null
          rev_no?: number
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          submitted_at?: string | null
          submitted_by?: string | null
          tenant_id?: string
          title?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "library_revisions_tenant_id_document_id_fkey"
            columns: ["tenant_id", "document_id"]
            isOneToOne: false
            referencedRelation: "library_documents"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      library_settings: {
        Row: {
          allow_author_approval: boolean
          creators: string
          escalation_days: number
          prefix: string
          reminder_days: number
          tenant_id: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          allow_author_approval?: boolean
          creators?: string
          escalation_days?: number
          prefix: string
          reminder_days?: number
          tenant_id: string
          updated_at?: string
          version?: number
        }
        Update: {
          allow_author_approval?: boolean
          creators?: string
          escalation_days?: number
          prefix?: string
          reminder_days?: number
          tenant_id?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "library_settings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      library_types: {
        Row: {
          active: boolean
          code: string
          external: boolean
          id: string
          name: string
          next_no: number
          retention_years: number
          review_months: number
          sections: NonNullable<Json>
          sort: number
          tenant_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          code: string
          external?: boolean
          id?: string
          name: string
          next_no?: number
          retention_years?: number
          review_months?: number
          sections?: NonNullable<Json>
          sort?: number
          tenant_id: string
          version?: number
        }
        Update: {
          active?: boolean
          code?: string
          external?: boolean
          id?: string
          name?: string
          next_no?: number
          retention_years?: number
          review_months?: number
          sections?: NonNullable<Json>
          sort?: number
          tenant_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "library_types_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      line_managers: {
        Row: {
          approve_leave: boolean
          approve_timesheets: boolean
          created_at: string
          created_by: string | null
          employee_id: string
          manager_employee_id: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          approve_leave?: boolean
          approve_timesheets?: boolean
          created_at?: string
          created_by?: string | null
          employee_id: string
          manager_employee_id: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          approve_leave?: boolean
          approve_timesheets?: boolean
          created_at?: string
          created_by?: string | null
          employee_id?: string
          manager_employee_id?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "line_managers_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: true
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "line_managers_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "line_managers_tenant_id_manager_employee_id_fkey"
            columns: ["tenant_id", "manager_employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      manager_flags: {
        Row: {
          employee_id: string
          flag_date: string
          id: string
          manager_employee_id: string
          message: string
          raised_at: string
          raised_by: string
          request_id: string
          resolution_note: string
          resolved_at: string | null
          resolved_by: string | null
          status: string
          tenant_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          employee_id: string
          flag_date: string
          id?: string
          manager_employee_id: string
          message: string
          raised_at?: string
          raised_by: string
          request_id: string
          resolution_note?: string
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          tenant_id: string
          version?: number
        }
        Update: {
          employee_id?: string
          flag_date?: string
          id?: string
          manager_employee_id?: string
          message?: string
          raised_at?: string
          raised_by?: string
          request_id?: string
          resolution_note?: string
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          tenant_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "manager_flags_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "manager_flags_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "manager_flags_tenant_id_manager_employee_id_fkey"
            columns: ["tenant_id", "manager_employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      milestone_baselines: {
        Row: {
          baseline_date: string
          baseline_no: number
          id: string
          milestone_id: string
          previous_date: string | null
          reason: string
          set_at: string
          set_by: string | null
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          baseline_date: string
          baseline_no: number
          id?: string
          milestone_id: string
          previous_date?: string | null
          reason: string
          set_at?: string
          set_by?: string | null
          tenant_id: string
        }
        Update: {
          baseline_date?: string
          baseline_no?: number
          id?: string
          milestone_id?: string
          previous_date?: string | null
          reason?: string
          set_at?: string
          set_by?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "milestone_baselines_tenant_id_milestone_id_fkey"
            columns: ["tenant_id", "milestone_id"]
            isOneToOne: false
            referencedRelation: "project_milestones"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      modules: {
        Row: {
          built: boolean
          depends_on: string[]
          description: string
          id: string
          kind: string
          name: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          built?: boolean
          depends_on?: string[]
          description: string
          id: string
          kind?: string
          name: string
          sort_order: number
        }
        Update: {
          built?: boolean
          depends_on?: string[]
          description?: string
          id?: string
          kind?: string
          name?: string
          sort_order?: number
        }
        Relationships: []
      }
      opportunities: {
        Row: {
          client_id: string
          close_reason: string
          closed_on: string | null
          contact_id: string | null
          convert_request_id: string | null
          created_at: string
          created_by: string | null
          decision_date: string | null
          delivery_end: string | null
          delivery_start: string | null
          estimated_hours: number | null
          fee: number | null
          final_budget_hours: number | null
          final_fee: number | null
          id: string
          next_action: string
          next_action_date: string | null
          owner_employee_id: string | null
          project_id: string | null
          reference: string | null
          request_id: string
          scope: string
          stage: string
          submission_deadline: string | null
          tenant_id: string
          title: string
          updated_at: string
          updated_by: string | null
          version: number
          win_probability: number | null
        }
        ComputedFields: never
        Insert: {
          client_id: string
          close_reason?: string
          closed_on?: string | null
          contact_id?: string | null
          convert_request_id?: string | null
          created_at?: string
          created_by?: string | null
          decision_date?: string | null
          delivery_end?: string | null
          delivery_start?: string | null
          estimated_hours?: number | null
          fee?: number | null
          final_budget_hours?: number | null
          final_fee?: number | null
          id?: string
          next_action?: string
          next_action_date?: string | null
          owner_employee_id?: string | null
          project_id?: string | null
          reference?: string | null
          request_id: string
          scope?: string
          stage?: string
          submission_deadline?: string | null
          tenant_id: string
          title: string
          updated_at?: string
          updated_by?: string | null
          version?: number
          win_probability?: number | null
        }
        Update: {
          client_id?: string
          close_reason?: string
          closed_on?: string | null
          contact_id?: string | null
          convert_request_id?: string | null
          created_at?: string
          created_by?: string | null
          decision_date?: string | null
          delivery_end?: string | null
          delivery_start?: string | null
          estimated_hours?: number | null
          fee?: number | null
          final_budget_hours?: number | null
          final_fee?: number | null
          id?: string
          next_action?: string
          next_action_date?: string | null
          owner_employee_id?: string | null
          project_id?: string | null
          reference?: string | null
          request_id?: string
          scope?: string
          stage?: string
          submission_deadline?: string | null
          tenant_id?: string
          title?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
          win_probability?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "opportunities_tenant_id_client_id_fkey"
            columns: ["tenant_id", "client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "opportunities_tenant_id_contact_id_fkey"
            columns: ["tenant_id", "contact_id"]
            isOneToOne: false
            referencedRelation: "client_contacts"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "opportunities_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunities_tenant_id_owner_employee_id_fkey"
            columns: ["tenant_id", "owner_employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "opportunities_tenant_id_project_id_fkey"
            columns: ["tenant_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      opportunity_events: {
        Row: {
          action: string
          changed_at: string
          changed_by: string | null
          details: NonNullable<Json>
          from_stage: string | null
          id: string
          opportunity_id: string
          reason: string
          tenant_id: string
          to_stage: string
        }
        ComputedFields: never
        Insert: {
          action: string
          changed_at?: string
          changed_by?: string | null
          details?: NonNullable<Json>
          from_stage?: string | null
          id?: string
          opportunity_id: string
          reason?: string
          tenant_id: string
          to_stage: string
        }
        Update: {
          action?: string
          changed_at?: string
          changed_by?: string | null
          details?: NonNullable<Json>
          from_stage?: string | null
          id?: string
          opportunity_id?: string
          reason?: string
          tenant_id?: string
          to_stage?: string
        }
        Relationships: [
          {
            foreignKeyName: "opportunity_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunity_events_tenant_id_opportunity_id_fkey"
            columns: ["tenant_id", "opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      opportunity_proposal_revisions: {
        Row: {
          basis: NonNullable<Json>
          finalised_at: string
          finalised_by: string | null
          id: string
          opportunity_id: string
          reference: string | null
          request_id: string
          revision_code: string
          revision_no: number
          sha256: string
          size_bytes: number
          snapshot: NonNullable<Json>
          storage_path: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          basis: NonNullable<Json>
          finalised_at?: string
          finalised_by?: string | null
          id?: string
          opportunity_id: string
          reference?: string | null
          request_id: string
          revision_code: string
          revision_no: number
          sha256: string
          size_bytes: number
          snapshot: NonNullable<Json>
          storage_path: string
          tenant_id: string
        }
        Update: {
          basis?: NonNullable<Json>
          finalised_at?: string
          finalised_by?: string | null
          id?: string
          opportunity_id?: string
          reference?: string | null
          request_id?: string
          revision_code?: string
          revision_no?: number
          sha256?: string
          size_bytes?: number
          snapshot?: NonNullable<Json>
          storage_path?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "opportunity_proposal_revisions_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunity_proposal_revisions_tenant_id_opportunity_id_fkey"
            columns: ["tenant_id", "opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      opportunity_proposals: {
        Row: {
          content: NonNullable<Json>
          created_at: string
          created_by: string | null
          id: string
          opportunity_id: string
          resume_step: number
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          content: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          id?: string
          opportunity_id: string
          resume_step?: number
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          content?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          id?: string
          opportunity_id?: string
          resume_step?: number
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "opportunity_proposals_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "opportunity_proposals_tenant_id_opportunity_id_fkey"
            columns: ["tenant_id", "opportunity_id"]
            isOneToOne: true
            referencedRelation: "opportunities"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      os_sign_ins: {
        Row: {
          day: string
          employee_id: string
          first_at: string
          recorded_at: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          day: string
          employee_id: string
          first_at: string
          recorded_at?: string
          tenant_id: string
        }
        Update: {
          day?: string
          employee_id?: string
          first_at?: string
          recorded_at?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "os_sign_ins_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "os_sign_ins_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      pathway_levels: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          name: string
          position: number
          responsibilities: string
          role_summary: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          position?: number
          responsibilities?: string
          role_summary?: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          position?: number
          responsibilities?: string
          role_summary?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "pathway_levels_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      performance_reviews: {
        Row: {
          agreed_goals: string
          completed_at: string | null
          created_at: string
          created_by: string | null
          employee_id: string
          employee_reflection: string
          feedback_at: string | null
          feedback_by: string | null
          id: string
          manager_feedback: string
          reflection_at: string | null
          reflection_by: string | null
          review_quarter: number
          review_year: number
          shared_manager_id: string | null
          status: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
          upward_at: string | null
          upward_feedback: string
          version: number
        }
        ComputedFields: never
        Insert: {
          agreed_goals?: string
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          employee_id: string
          employee_reflection?: string
          feedback_at?: string | null
          feedback_by?: string | null
          id?: string
          manager_feedback?: string
          reflection_at?: string | null
          reflection_by?: string | null
          review_quarter: number
          review_year: number
          shared_manager_id?: string | null
          status?: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          upward_at?: string | null
          upward_feedback?: string
          version?: number
        }
        Update: {
          agreed_goals?: string
          completed_at?: string | null
          created_at?: string
          created_by?: string | null
          employee_id?: string
          employee_reflection?: string
          feedback_at?: string | null
          feedback_by?: string | null
          id?: string
          manager_feedback?: string
          reflection_at?: string | null
          reflection_by?: string | null
          review_quarter?: number
          review_year?: number
          shared_manager_id?: string | null
          status?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          upward_at?: string | null
          upward_feedback?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "performance_reviews_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "performance_reviews_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      personal_tasks: {
        Row: {
          created_at: string
          done_at: string | null
          due_on: string | null
          id: string
          notes: string
          priority: string
          project_id: string | null
          tenant_id: string
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          done_at?: string | null
          due_on?: string | null
          id?: string
          notes?: string
          priority?: string
          project_id?: string | null
          tenant_id: string
          title: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          created_at?: string
          done_at?: string | null
          due_on?: string | null
          id?: string
          notes?: string
          priority?: string
          project_id?: string | null
          tenant_id?: string
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "personal_tasks_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "personal_tasks_tenant_id_project_id_fkey"
            columns: ["tenant_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      plan_appendix_issues: {
        Row: {
          id: string
          opportunity_id: string
          page_size: string
          pages: number
          programme_id: string
          programme_revision: string
          programme_title: string
          programme_version: number
          recorded_at: string
          recorded_by: string
          revision_id: string
          sha256: string
          size_bytes: number
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          opportunity_id: string
          page_size: string
          pages: number
          programme_id: string
          programme_revision: string
          programme_title: string
          programme_version: number
          recorded_at?: string
          recorded_by: string
          revision_id: string
          sha256: string
          size_bytes: number
          tenant_id: string
        }
        Update: {
          id?: string
          opportunity_id?: string
          page_size?: string
          pages?: number
          programme_id?: string
          programme_revision?: string
          programme_title?: string
          programme_version?: number
          recorded_at?: string
          recorded_by?: string
          revision_id?: string
          sha256?: string
          size_bytes?: number
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "plan_appendix_issues_revision_id_fkey"
            columns: ["revision_id"]
            isOneToOne: true
            referencedRelation: "opportunity_proposal_revisions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "plan_appendix_issues_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "plan_appendix_issues_tenant_id_opportunity_id_fkey"
            columns: ["tenant_id", "opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "plan_appendix_issues_tenant_id_programme_id_fkey"
            columns: ["tenant_id", "programme_id"]
            isOneToOne: false
            referencedRelation: "plan_programmes"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      plan_programmes: {
        Row: {
          archived_at: string | null
          archived_by: string | null
          content: NonNullable<Json>
          created_at: string
          created_by: string
          id: string
          kind: string
          opportunity_id: string | null
          project_id: string | null
          request_id: string
          revision: string
          tenant_id: string
          title: string
          updated_at: string
          updated_by: string
          version: number
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          archived_by?: string | null
          content: NonNullable<Json>
          created_at?: string
          created_by: string
          id?: string
          kind?: string
          opportunity_id?: string | null
          project_id?: string | null
          request_id: string
          revision?: string
          tenant_id: string
          title: string
          updated_at?: string
          updated_by: string
          version?: number
        }
        Update: {
          archived_at?: string | null
          archived_by?: string | null
          content?: NonNullable<Json>
          created_at?: string
          created_by?: string
          id?: string
          kind?: string
          opportunity_id?: string | null
          project_id?: string | null
          request_id?: string
          revision?: string
          tenant_id?: string
          title?: string
          updated_at?: string
          updated_by?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "plan_programmes_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "plan_programmes_tenant_id_opportunity_id_fkey"
            columns: ["tenant_id", "opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "plan_programmes_tenant_id_project_id_fkey"
            columns: ["tenant_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      plan_proposal_appendices: {
        Row: {
          attached_at: string
          attached_by: string
          id: string
          opportunity_id: string
          page_size: string
          pages: number
          programme_id: string
          programme_revision: string
          programme_title: string
          programme_version: number
          sha256: string
          size_bytes: number
          storage_path: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          attached_at?: string
          attached_by: string
          id?: string
          opportunity_id: string
          page_size: string
          pages: number
          programme_id: string
          programme_revision: string
          programme_title: string
          programme_version: number
          sha256: string
          size_bytes: number
          storage_path: string
          tenant_id: string
        }
        Update: {
          attached_at?: string
          attached_by?: string
          id?: string
          opportunity_id?: string
          page_size?: string
          pages?: number
          programme_id?: string
          programme_revision?: string
          programme_title?: string
          programme_version?: number
          sha256?: string
          size_bytes?: number
          storage_path?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "plan_proposal_appendices_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "plan_proposal_appendices_tenant_id_opportunity_id_fkey"
            columns: ["tenant_id", "opportunity_id"]
            isOneToOne: true
            referencedRelation: "opportunities"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "plan_proposal_appendices_tenant_id_programme_id_fkey"
            columns: ["tenant_id", "programme_id"]
            isOneToOne: false
            referencedRelation: "plan_programmes"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      platform_admin_bootstrap: {
        Row: {
          created_at: string
          email: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
        }
        Update: {
          created_at?: string
          email?: string
        }
        Relationships: []
      }
      platform_admins: {
        Row: {
          created_at: string
          email: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          user_id: string
        }
        Update: {
          created_at?: string
          email?: string
          user_id?: string
        }
        Relationships: []
      }
      platform_business_deletions: {
        Row: {
          business_id: string
          business_name: string
          deleted_at: string
          deleted_by: string
          display_name: string
          files_found: number
          id: string
          rows_removed: number
          was_demo: boolean
        }
        ComputedFields: never
        Insert: {
          business_id: string
          business_name: string
          deleted_at?: string
          deleted_by: string
          display_name: string
          files_found: number
          id?: string
          rows_removed: number
          was_demo: boolean
        }
        Update: {
          business_id?: string
          business_name?: string
          deleted_at?: string
          deleted_by?: string
          display_name?: string
          files_found?: number
          id?: string
          rows_removed?: number
          was_demo?: boolean
        }
        Relationships: []
      }
      programme_reviews: {
        Row: {
          checklist: NonNullable<Json>
          id: string
          note: string
          outcome: string
          project_id: string
          record_id: string
          record_version: number
          reviewed_at: string
          reviewer_id: string | null
          self_review: boolean
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          checklist: NonNullable<Json>
          id?: string
          note?: string
          outcome: string
          project_id: string
          record_id: string
          record_version: number
          reviewed_at?: string
          reviewer_id?: string | null
          self_review?: boolean
          tenant_id: string
        }
        Update: {
          checklist?: NonNullable<Json>
          id?: string
          note?: string
          outcome?: string
          project_id?: string
          record_id?: string
          record_version?: number
          reviewed_at?: string
          reviewer_id?: string | null
          self_review?: boolean
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "programme_reviews_tenant_id_record_id_fkey"
            columns: ["tenant_id", "record_id"]
            isOneToOne: false
            referencedRelation: "project_records"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      project_appointments: {
        Row: {
          appointment_basis: string
          construction_contract: string
          contracting_client_id: string
          created_at: string
          created_by: string | null
          document_file_id: string | null
          document_version: number | null
          ends_on: string | null
          execution_status: string
          id: string
          identity_snapshot: NonNullable<Json>
          invoicing_client_id: string
          planning_software: string
          project_id: string
          scope: string
          stages: NonNullable<Json>
          starts_on: string | null
          status: string
          tenant_id: string
          title: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          appointment_basis?: string
          construction_contract?: string
          contracting_client_id: string
          created_at?: string
          created_by?: string | null
          document_file_id?: string | null
          document_version?: number | null
          ends_on?: string | null
          execution_status?: string
          id?: string
          identity_snapshot?: NonNullable<Json>
          invoicing_client_id: string
          planning_software?: string
          project_id: string
          scope?: string
          stages?: NonNullable<Json>
          starts_on?: string | null
          status?: string
          tenant_id: string
          title: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          appointment_basis?: string
          construction_contract?: string
          contracting_client_id?: string
          created_at?: string
          created_by?: string | null
          document_file_id?: string | null
          document_version?: number | null
          ends_on?: string | null
          execution_status?: string
          id?: string
          identity_snapshot?: NonNullable<Json>
          invoicing_client_id?: string
          planning_software?: string
          project_id?: string
          scope?: string
          stages?: NonNullable<Json>
          starts_on?: string | null
          status?: string
          tenant_id?: string
          title?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "project_appointments_tenant_id_contracting_client_id_fkey"
            columns: ["tenant_id", "contracting_client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "project_appointments_tenant_id_document_file_id_fkey"
            columns: ["tenant_id", "document_file_id"]
            isOneToOne: false
            referencedRelation: "project_files"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "project_appointments_tenant_id_invoicing_client_id_fkey"
            columns: ["tenant_id", "invoicing_client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "project_appointments_tenant_id_project_id_fkey"
            columns: ["tenant_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      project_client_approval: {
        Row: {
          expenses_required: boolean
          project_id: string
          tenant_id: string
          time_required: boolean
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          expenses_required?: boolean
          project_id: string
          tenant_id: string
          time_required?: boolean
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          expenses_required?: boolean
          project_id?: string
          tenant_id?: string
          time_required?: boolean
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "project_client_approval_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_client_approval_tenant_id_project_id_fkey"
            columns: ["tenant_id", "project_id"]
            isOneToOne: true
            referencedRelation: "projects"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      project_commercials: {
        Row: {
          agreed_fee: number | null
          budget_basis: string
          budget_hours: number | null
          created_at: string
          created_by: string | null
          forecast_final_account: number | null
          forecast_note: string
          forecast_updated_on: string | null
          original_budget: number | null
          project_id: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          agreed_fee?: number | null
          budget_basis?: string
          budget_hours?: number | null
          created_at?: string
          created_by?: string | null
          forecast_final_account?: number | null
          forecast_note?: string
          forecast_updated_on?: string | null
          original_budget?: number | null
          project_id: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          agreed_fee?: number | null
          budget_basis?: string
          budget_hours?: number | null
          created_at?: string
          created_by?: string | null
          forecast_final_account?: number | null
          forecast_note?: string
          forecast_updated_on?: string | null
          original_budget?: number | null
          project_id?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "project_commercials_tenant_id_project_id_fkey"
            columns: ["tenant_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      project_fee_agreements: {
        Row: {
          agreed_on: string | null
          agreement_reference: string
          appointment_id: string | null
          basis: string
          created_at: string
          created_by: string | null
          hours_per_day: number | null
          monthly_amount: number | null
          note: string
          original_fee: number | null
          original_hours: number | null
          project_id: string
          tenant_id: string
          unit_rate: number | null
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          agreed_on?: string | null
          agreement_reference?: string
          appointment_id?: string | null
          basis: string
          created_at?: string
          created_by?: string | null
          hours_per_day?: number | null
          monthly_amount?: number | null
          note?: string
          original_fee?: number | null
          original_hours?: number | null
          project_id: string
          tenant_id: string
          unit_rate?: number | null
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          agreed_on?: string | null
          agreement_reference?: string
          appointment_id?: string | null
          basis?: string
          created_at?: string
          created_by?: string | null
          hours_per_day?: number | null
          monthly_amount?: number | null
          note?: string
          original_fee?: number | null
          original_hours?: number | null
          project_id?: string
          tenant_id?: string
          unit_rate?: number | null
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "project_fee_agreements_tenant_id_appointment_id_fkey"
            columns: ["tenant_id", "appointment_id"]
            isOneToOne: false
            referencedRelation: "project_appointments"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "project_fee_agreements_tenant_id_project_id_fkey"
            columns: ["tenant_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      project_file_versions: {
        Row: {
          file_id: string
          file_name: string
          id: string
          mime_type: string
          note: string
          size_bytes: number
          storage_path: string
          tenant_id: string
          uploaded_at: string
          uploaded_by: string | null
          version_no: number
        }
        ComputedFields: never
        Insert: {
          file_id: string
          file_name: string
          id?: string
          mime_type?: string
          note?: string
          size_bytes?: number
          storage_path: string
          tenant_id: string
          uploaded_at?: string
          uploaded_by?: string | null
          version_no: number
        }
        Update: {
          file_id?: string
          file_name?: string
          id?: string
          mime_type?: string
          note?: string
          size_bytes?: number
          storage_path?: string
          tenant_id?: string
          uploaded_at?: string
          uploaded_by?: string | null
          version_no?: number
        }
        Relationships: [
          {
            foreignKeyName: "project_file_versions_tenant_id_file_id_fkey"
            columns: ["tenant_id", "file_id"]
            isOneToOne: false
            referencedRelation: "project_files"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      project_files: {
        Row: {
          caption: string
          created_at: string
          created_by: string | null
          current_version: number
          folder_id: string | null
          id: string
          module_id: string
          project_id: string
          tags: string[]
          tenant_id: string
          title: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          caption?: string
          created_at?: string
          created_by?: string | null
          current_version?: number
          folder_id?: string | null
          id?: string
          module_id: string
          project_id: string
          tags?: string[]
          tenant_id: string
          title: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          caption?: string
          created_at?: string
          created_by?: string | null
          current_version?: number
          folder_id?: string | null
          id?: string
          module_id?: string
          project_id?: string
          tags?: string[]
          tenant_id?: string
          title?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "project_files_module_id_fkey"
            columns: ["module_id"]
            isOneToOne: false
            referencedRelation: "modules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_files_tenant_id_folder_id_fkey"
            columns: ["tenant_id", "folder_id"]
            isOneToOne: false
            referencedRelation: "project_folders"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "project_files_tenant_id_project_id_fkey"
            columns: ["tenant_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      project_financial_estimates: {
        Row: {
          as_at: string
          cost_to_complete: number | null
          created_at: string
          created_by: string | null
          id: string
          note: string
          progress_percent: number | null
          project_id: string
          request_id: string
          revision: number | null
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          as_at: string
          cost_to_complete?: number | null
          created_at?: string
          created_by?: string | null
          id?: string
          note?: string
          progress_percent?: number | null
          project_id: string
          request_id: string
          revision?: number | null
          tenant_id: string
        }
        Update: {
          as_at?: string
          cost_to_complete?: number | null
          created_at?: string
          created_by?: string | null
          id?: string
          note?: string
          progress_percent?: number | null
          project_id?: string
          request_id?: string
          revision?: number | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_financial_estimates_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_financial_estimates_tenant_id_project_id_fkey"
            columns: ["tenant_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      project_folders: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          name: string
          parent_id: string | null
          project_id: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          parent_id?: string | null
          project_id: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          parent_id?: string | null
          project_id?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "project_folders_tenant_id_parent_id_fkey"
            columns: ["tenant_id", "parent_id"]
            isOneToOne: false
            referencedRelation: "project_folders"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "project_folders_tenant_id_project_id_fkey"
            columns: ["tenant_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      project_health_settings: {
        Row: {
          actions_weight: number
          commercial_weight: number
          created_at: string
          created_by: string | null
          inherit_business_weights: boolean
          milestones_weight: number
          project_id: string
          qa_weight: number
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          actions_weight?: number
          commercial_weight?: number
          created_at?: string
          created_by?: string | null
          inherit_business_weights?: boolean
          milestones_weight?: number
          project_id: string
          qa_weight?: number
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          actions_weight?: number
          commercial_weight?: number
          created_at?: string
          created_by?: string | null
          inherit_business_weights?: boolean
          milestones_weight?: number
          project_id?: string
          qa_weight?: number
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "project_health_settings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_health_settings_tenant_id_project_id_fkey"
            columns: ["tenant_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      project_key_dates: {
        Row: {
          achieved_on: string | null
          created_at: string
          created_by: string | null
          due_on: string
          id: string
          label: string
          project_id: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          achieved_on?: string | null
          created_at?: string
          created_by?: string | null
          due_on: string
          id?: string
          label: string
          project_id: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          achieved_on?: string | null
          created_at?: string
          created_by?: string | null
          due_on?: string
          id?: string
          label?: string
          project_id?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "project_key_dates_tenant_id_project_id_fkey"
            columns: ["tenant_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      project_milestones: {
        Row: {
          actual_date: string | null
          baseline_date: string | null
          created_at: string
          created_by: string | null
          forecast_date: string | null
          forecast_updated_on: string | null
          id: string
          name: string
          notes: string
          project_id: string
          sort_order: number
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          actual_date?: string | null
          baseline_date?: string | null
          created_at?: string
          created_by?: string | null
          forecast_date?: string | null
          forecast_updated_on?: string | null
          id?: string
          name: string
          notes?: string
          project_id: string
          sort_order?: number
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          actual_date?: string | null
          baseline_date?: string | null
          created_at?: string
          created_by?: string | null
          forecast_date?: string | null
          forecast_updated_on?: string | null
          id?: string
          name?: string
          notes?: string
          project_id?: string
          sort_order?: number
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "project_milestones_tenant_id_project_id_fkey"
            columns: ["tenant_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      project_modules: {
        Row: {
          changed_at: string
          changed_by: string | null
          enabled: boolean
          module_id: string
          project_id: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          changed_by?: string | null
          enabled?: boolean
          module_id: string
          project_id: string
          tenant_id: string
        }
        Update: {
          changed_at?: string
          changed_by?: string | null
          enabled?: boolean
          module_id?: string
          project_id?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_modules_module_id_fkey"
            columns: ["module_id"]
            isOneToOne: false
            referencedRelation: "modules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_modules_tenant_id_project_id_fkey"
            columns: ["tenant_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      project_numbering_settings: {
        Row: {
          confirmed_at: string | null
          confirmed_by: string | null
          created_at: string
          id: string
          next_number: number | null
          reserved_through: number
          tenant_id: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          confirmed_at?: string | null
          confirmed_by?: string | null
          created_at?: string
          id?: string
          next_number?: number | null
          reserved_through: number
          tenant_id: string
          updated_at?: string
          version?: number
        }
        Update: {
          confirmed_at?: string | null
          confirmed_by?: string | null
          created_at?: string
          id?: string
          next_number?: number | null
          reserved_through?: number
          tenant_id?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "project_numbering_settings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      project_numbers: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          note: string
          number: number
          opportunity_id: string | null
          project_id: string | null
          reference: string
          request_id: string | null
          sector: string
          service: string
          source: string
          tenant_id: string
          title: string
          year2: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          note?: string
          number: number
          opportunity_id?: string | null
          project_id?: string | null
          reference: string
          request_id?: string | null
          sector: string
          service: string
          source: string
          tenant_id: string
          title?: string
          year2: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          note?: string
          number?: number
          opportunity_id?: string | null
          project_id?: string | null
          reference?: string
          request_id?: string | null
          sector?: string
          service?: string
          source?: string
          tenant_id?: string
          title?: string
          year2?: number
        }
        Relationships: [
          {
            foreignKeyName: "project_numbers_opportunity_fk"
            columns: ["tenant_id", "opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "project_numbers_project_fk"
            columns: ["tenant_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "project_numbers_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      project_organisations: {
        Row: {
          contact_email: string | null
          contact_name: string | null
          contact_phone: string | null
          created_at: string
          created_by: string | null
          id: string
          name: string
          org_role: string
          project_id: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          contact_email?: string | null
          contact_name?: string | null
          contact_phone?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          name: string
          org_role?: string
          project_id: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          contact_email?: string | null
          contact_name?: string | null
          contact_phone?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          name?: string
          org_role?: string
          project_id?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "project_organisations_tenant_id_project_id_fkey"
            columns: ["tenant_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      project_record_counters: {
        Row: {
          last_value: number
          module_id: string
          project_id: string
        }
        ComputedFields: never
        Insert: {
          last_value?: number
          module_id: string
          project_id: string
        }
        Update: {
          last_value?: number
          module_id?: string
          project_id?: string
        }
        Relationships: []
      }
      project_records: {
        Row: {
          completed_on: string | null
          created_at: string
          created_by: string | null
          description: string
          due_date: string | null
          event_date: string | null
          fields: NonNullable<Json>
          id: string
          is_closed: boolean
          location: string
          module_id: string
          project_id: string
          reference: string
          responsible_employee_id: string | null
          status: string
          tenant_id: string
          title: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          completed_on?: string | null
          created_at?: string
          created_by?: string | null
          description?: string
          due_date?: string | null
          event_date?: string | null
          fields?: NonNullable<Json>
          id?: string
          is_closed?: boolean
          location?: string
          module_id: string
          project_id: string
          reference?: string
          responsible_employee_id?: string | null
          status?: string
          tenant_id: string
          title: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          completed_on?: string | null
          created_at?: string
          created_by?: string | null
          description?: string
          due_date?: string | null
          event_date?: string | null
          fields?: NonNullable<Json>
          id?: string
          is_closed?: boolean
          location?: string
          module_id?: string
          project_id?: string
          reference?: string
          responsible_employee_id?: string | null
          status?: string
          tenant_id?: string
          title?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "project_records_module_id_fkey"
            columns: ["module_id"]
            isOneToOne: false
            referencedRelation: "modules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "project_records_tenant_id_project_id_fkey"
            columns: ["tenant_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "project_records_tenant_id_responsible_employee_id_fkey"
            columns: ["tenant_id", "responsible_employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      project_reference_aliases: {
        Row: {
          alias: string
          created_at: string
          created_by: string | null
          id: string
          project_id: string
          reason: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          alias: string
          created_at?: string
          created_by?: string | null
          id?: string
          project_id: string
          reason?: string
          tenant_id: string
        }
        Update: {
          alias?: string
          created_at?: string
          created_by?: string | null
          id?: string
          project_id?: string
          reason?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_reference_aliases_project_fk"
            columns: ["tenant_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "project_reference_aliases_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      project_reference_counters: {
        Row: {
          last_value: number
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          last_value?: number
          tenant_id: string
        }
        Update: {
          last_value?: number
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_reference_counters_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      project_team: {
        Row: {
          created_at: string
          created_by: string | null
          employee_id: string
          id: string
          project_id: string
          project_role: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          employee_id: string
          id?: string
          project_id: string
          project_role?: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          employee_id?: string
          id?: string
          project_id?: string
          project_role?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "project_team_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "project_team_tenant_id_project_id_fkey"
            columns: ["tenant_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      project_templates: {
        Row: {
          active: boolean
          created_at: string
          created_by: string | null
          description: string
          folder_paths: string[]
          id: string
          module_ids: string[]
          name: string
          settings: NonNullable<Json>
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          description?: string
          folder_paths?: string[]
          id?: string
          module_ids?: string[]
          name: string
          settings?: NonNullable<Json>
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          active?: boolean
          created_at?: string
          created_by?: string | null
          description?: string
          folder_paths?: string[]
          id?: string
          module_ids?: string[]
          name?: string
          settings?: NonNullable<Json>
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "project_templates_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      projects: {
        Row: {
          client_id: string | null
          contract_form: string
          contract_notes: string
          contract_reference: string
          created_at: string
          created_by: string | null
          description: string
          id: string
          name: string
          number_id: string | null
          planned_finish_date: string
          project_manager_id: string | null
          reference: string
          scope: string
          sector_code: string | null
          service_code: string | null
          sharepoint_folder_url: string | null
          site_address: string
          start_date: string
          status: Database["public"]["Enums"]["project_status"]
          template_id: string | null
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          client_id?: string | null
          contract_form?: string
          contract_notes?: string
          contract_reference?: string
          created_at?: string
          created_by?: string | null
          description?: string
          id?: string
          name: string
          number_id?: string | null
          planned_finish_date: string
          project_manager_id?: string | null
          reference: string
          scope?: string
          sector_code?: string | null
          service_code?: string | null
          sharepoint_folder_url?: string | null
          site_address?: string
          start_date: string
          status?: Database["public"]["Enums"]["project_status"]
          template_id?: string | null
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          client_id?: string | null
          contract_form?: string
          contract_notes?: string
          contract_reference?: string
          created_at?: string
          created_by?: string | null
          description?: string
          id?: string
          name?: string
          number_id?: string | null
          planned_finish_date?: string
          project_manager_id?: string | null
          reference?: string
          scope?: string
          sector_code?: string | null
          service_code?: string | null
          sharepoint_folder_url?: string | null
          site_address?: string
          start_date?: string
          status?: Database["public"]["Enums"]["project_status"]
          template_id?: string | null
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "projects_number_fk"
            columns: ["tenant_id", "number_id"]
            isOneToOne: false
            referencedRelation: "project_numbers"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "projects_tenant_id_client_id_fkey"
            columns: ["tenant_id", "client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "projects_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "projects_tenant_id_project_manager_id_fkey"
            columns: ["tenant_id", "project_manager_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      proposal_signing_events: {
        Row: {
          action: string
          actor_id: string | null
          detail: NonNullable<Json>
          id: string
          occurred_at: string
          signing_id: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          detail?: NonNullable<Json>
          id?: string
          occurred_at?: string
          signing_id: string
          tenant_id: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          detail?: NonNullable<Json>
          id?: string
          occurred_at?: string
          signing_id?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "proposal_signing_events_tenant_id_signing_id_fkey"
            columns: ["tenant_id", "signing_id"]
            isOneToOne: false
            referencedRelation: "proposal_signings"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      proposal_signings: {
        Row: {
          certificate_path: string | null
          certificate_sha256: string | null
          client_name: string
          close_reason: string
          created_at: string
          created_by: string | null
          demo: boolean
          envelope_id: string | null
          envelope_status: string | null
          envelope_synced_at: string | null
          id: string
          issue_note: string
          issued_by: string | null
          issued_on: string | null
          method: string | null
          opportunity_id: string
          po_number: string
          po_state: string
          reference: string | null
          reminder_on: string | null
          request_id: string
          review_note: string
          reviewed_at: string | null
          reviewed_by: string | null
          revision_code: string
          revision_id: string
          send_request_id: string | null
          signed_name: string | null
          signed_on: string | null
          signed_pdf_path: string | null
          signed_pdf_sha256: string | null
          signed_recorded_at: string | null
          signed_recorded_by: string | null
          signer_email: string
          signer_name: string
          status: string
          tenant_id: string
          title: string
          total_pence: number | null
          updated_at: string
          valid_until: string | null
          verified: boolean
          version: number
        }
        ComputedFields: never
        Insert: {
          certificate_path?: string | null
          certificate_sha256?: string | null
          client_name?: string
          close_reason?: string
          created_at?: string
          created_by?: string | null
          demo?: boolean
          envelope_id?: string | null
          envelope_status?: string | null
          envelope_synced_at?: string | null
          id?: string
          issue_note?: string
          issued_by?: string | null
          issued_on?: string | null
          method?: string | null
          opportunity_id: string
          po_number?: string
          po_state?: string
          reference?: string | null
          reminder_on?: string | null
          request_id: string
          review_note?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          revision_code: string
          revision_id: string
          send_request_id?: string | null
          signed_name?: string | null
          signed_on?: string | null
          signed_pdf_path?: string | null
          signed_pdf_sha256?: string | null
          signed_recorded_at?: string | null
          signed_recorded_by?: string | null
          signer_email: string
          signer_name: string
          status?: string
          tenant_id: string
          title?: string
          total_pence?: number | null
          updated_at?: string
          valid_until?: string | null
          verified?: boolean
          version?: number
        }
        Update: {
          certificate_path?: string | null
          certificate_sha256?: string | null
          client_name?: string
          close_reason?: string
          created_at?: string
          created_by?: string | null
          demo?: boolean
          envelope_id?: string | null
          envelope_status?: string | null
          envelope_synced_at?: string | null
          id?: string
          issue_note?: string
          issued_by?: string | null
          issued_on?: string | null
          method?: string | null
          opportunity_id?: string
          po_number?: string
          po_state?: string
          reference?: string | null
          reminder_on?: string | null
          request_id?: string
          review_note?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          revision_code?: string
          revision_id?: string
          send_request_id?: string | null
          signed_name?: string | null
          signed_on?: string | null
          signed_pdf_path?: string | null
          signed_pdf_sha256?: string | null
          signed_recorded_at?: string | null
          signed_recorded_by?: string | null
          signer_email?: string
          signer_name?: string
          status?: string
          tenant_id?: string
          title?: string
          total_pence?: number | null
          updated_at?: string
          valid_until?: string | null
          verified?: boolean
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "proposal_signings_revision_id_fkey"
            columns: ["revision_id"]
            isOneToOne: false
            referencedRelation: "opportunity_proposal_revisions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proposal_signings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "proposal_signings_tenant_id_opportunity_id_fkey"
            columns: ["tenant_id", "opportunity_id"]
            isOneToOne: false
            referencedRelation: "opportunities"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      record_comments: {
        Row: {
          author_id: string
          body: string
          created_at: string
          id: string
          record_id: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          author_id?: string
          body: string
          created_at?: string
          id?: string
          record_id: string
          tenant_id: string
        }
        Update: {
          author_id?: string
          body?: string
          created_at?: string
          id?: string
          record_id?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "record_comments_tenant_id_record_id_fkey"
            columns: ["tenant_id", "record_id"]
            isOneToOne: false
            referencedRelation: "project_records"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      record_links: {
        Row: {
          created_at: string
          created_by: string | null
          from_record_id: string
          id: string
          tenant_id: string
          to_record_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          from_record_id: string
          id?: string
          tenant_id: string
          to_record_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          from_record_id?: string
          id?: string
          tenant_id?: string
          to_record_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "record_links_tenant_id_from_record_id_fkey"
            columns: ["tenant_id", "from_record_id"]
            isOneToOne: false
            referencedRelation: "project_records"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "record_links_tenant_id_to_record_id_fkey"
            columns: ["tenant_id", "to_record_id"]
            isOneToOne: false
            referencedRelation: "project_records"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      recruitment_applications: {
        Row: {
          applied_on: string
          archived_at: string | null
          candidate_id: string
          created_at: string
          created_by: string | null
          cv_name: string | null
          cv_path: string | null
          handed_over_at: string | null
          hired_employee_id: string | null
          id: string
          interview_feedback: string
          interview_on: string | null
          next_action: string
          next_action_due: string | null
          notes: string
          outcome_reason: string
          owner_employee_id: string | null
          retention_review_on: string | null
          source: string
          stage: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
          vacancy_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          applied_on: string
          archived_at?: string | null
          candidate_id: string
          created_at?: string
          created_by?: string | null
          cv_name?: string | null
          cv_path?: string | null
          handed_over_at?: string | null
          hired_employee_id?: string | null
          id?: string
          interview_feedback?: string
          interview_on?: string | null
          next_action?: string
          next_action_due?: string | null
          notes?: string
          outcome_reason?: string
          owner_employee_id?: string | null
          retention_review_on?: string | null
          source?: string
          stage?: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          vacancy_id: string
          version?: number
        }
        Update: {
          applied_on?: string
          archived_at?: string | null
          candidate_id?: string
          created_at?: string
          created_by?: string | null
          cv_name?: string | null
          cv_path?: string | null
          handed_over_at?: string | null
          hired_employee_id?: string | null
          id?: string
          interview_feedback?: string
          interview_on?: string | null
          next_action?: string
          next_action_due?: string | null
          notes?: string
          outcome_reason?: string
          owner_employee_id?: string | null
          retention_review_on?: string | null
          source?: string
          stage?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          vacancy_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "recruitment_applications_tenant_id_candidate_id_fkey"
            columns: ["tenant_id", "candidate_id"]
            isOneToOne: false
            referencedRelation: "recruitment_candidates"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "recruitment_applications_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recruitment_applications_tenant_id_hired_employee_id_fkey"
            columns: ["tenant_id", "hired_employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "recruitment_applications_tenant_id_owner_employee_id_fkey"
            columns: ["tenant_id", "owner_employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "recruitment_applications_tenant_id_vacancy_id_fkey"
            columns: ["tenant_id", "vacancy_id"]
            isOneToOne: false
            referencedRelation: "recruitment_vacancies"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      recruitment_candidates: {
        Row: {
          created_at: string
          created_by: string | null
          email: string | null
          full_name: string
          id: string
          phone: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          email?: string | null
          full_name: string
          id?: string
          phone?: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          email?: string | null
          full_name?: string
          id?: string
          phone?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "recruitment_candidates_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      recruitment_events: {
        Row: {
          actor: string | null
          application_id: string | null
          at: string
          from_value: string | null
          id: string
          kind: string
          note: string
          tenant_id: string
          to_value: string | null
          vacancy_id: string
        }
        ComputedFields: never
        Insert: {
          actor?: string | null
          application_id?: string | null
          at?: string
          from_value?: string | null
          id?: string
          kind: string
          note?: string
          tenant_id: string
          to_value?: string | null
          vacancy_id: string
        }
        Update: {
          actor?: string | null
          application_id?: string | null
          at?: string
          from_value?: string | null
          id?: string
          kind?: string
          note?: string
          tenant_id?: string
          to_value?: string | null
          vacancy_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "recruitment_events_tenant_id_application_id_fkey"
            columns: ["tenant_id", "application_id"]
            isOneToOne: false
            referencedRelation: "recruitment_applications"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "recruitment_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recruitment_events_tenant_id_vacancy_id_fkey"
            columns: ["tenant_id", "vacancy_id"]
            isOneToOne: false
            referencedRelation: "recruitment_vacancies"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      recruitment_vacancies: {
        Row: {
          archived_at: string | null
          closes_on: string | null
          created_at: string
          created_by: string | null
          id: string
          notes: string
          number: number
          opens_on: string | null
          owner_employee_id: string | null
          reference: string
          salary_max: number | null
          salary_min: number | null
          status: string
          tenant_id: string
          title: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          closes_on?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          notes?: string
          number: number
          opens_on?: string | null
          owner_employee_id?: string | null
          reference: string
          salary_max?: number | null
          salary_min?: number | null
          status?: string
          tenant_id: string
          title: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          archived_at?: string | null
          closes_on?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          notes?: string
          number?: number
          opens_on?: string | null
          owner_employee_id?: string | null
          reference?: string
          salary_max?: number | null
          salary_min?: number | null
          status?: string
          tenant_id?: string
          title?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "recruitment_vacancies_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "recruitment_vacancies_tenant_id_owner_employee_id_fkey"
            columns: ["tenant_id", "owner_employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      report_issues: {
        Row: {
          content_hash: string
          file_id: string
          file_version: number
          id: string
          issue_no: number
          issued_at: string
          issued_by: string
          module_id: string
          note: string
          project_id: string
          record_id: string
          snapshot: NonNullable<Json>
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          content_hash: string
          file_id: string
          file_version: number
          id?: string
          issue_no: number
          issued_at?: string
          issued_by: string
          module_id: string
          note?: string
          project_id: string
          record_id: string
          snapshot: NonNullable<Json>
          tenant_id: string
        }
        Update: {
          content_hash?: string
          file_id?: string
          file_version?: number
          id?: string
          issue_no?: number
          issued_at?: string
          issued_by?: string
          module_id?: string
          note?: string
          project_id?: string
          record_id?: string
          snapshot?: NonNullable<Json>
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "report_issues_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "report_issues_tenant_id_project_id_fkey"
            columns: ["tenant_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "report_issues_tenant_id_record_id_fkey"
            columns: ["tenant_id", "record_id"]
            isOneToOne: false
            referencedRelation: "project_records"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      river_control_events: {
        Row: {
          action: string
          actor_id: string
          id: string
          occurred_at: string
          target_user_id: string | null
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id: string
          id?: string
          occurred_at?: string
          target_user_id?: string | null
          tenant_id: string
        }
        Update: {
          action?: string
          actor_id?: string
          id?: string
          occurred_at?: string
          target_user_id?: string | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "river_control_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      river_grants: {
        Row: {
          scopes: string[]
          tenant_id: string
          updated_at: string
          user_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          scopes: string[]
          tenant_id: string
          updated_at?: string
          user_id: string
          version?: number
        }
        Update: {
          scopes?: string[]
          tenant_id?: string
          updated_at?: string
          user_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "river_grants_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "river_grants_tenant_id_user_id_fkey"
            columns: ["tenant_id", "user_id"]
            isOneToOne: true
            referencedRelation: "tenant_memberships"
            referencedColumns: ["tenant_id", "user_id"]
          },
        ]
      }
      river_library_access: {
        Row: {
          granted_at: string
          granted_by: string
          tenant_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          granted_at?: string
          granted_by: string
          tenant_id: string
          user_id: string
        }
        Update: {
          granted_at?: string
          granted_by?: string
          tenant_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "river_library_access_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      river_settings: {
        Row: {
          emergency_off: boolean
          input_char_limit: number | null
          output_token_limit: number | null
          request_limit: number | null
          requested_credit_budget: number | null
          tenant_id: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          emergency_off?: boolean
          input_char_limit?: number | null
          output_token_limit?: number | null
          request_limit?: number | null
          requested_credit_budget?: number | null
          tenant_id: string
          updated_at?: string
          version?: number
        }
        Update: {
          emergency_off?: boolean
          input_char_limit?: number | null
          output_token_limit?: number | null
          request_limit?: number | null
          requested_credit_budget?: number | null
          tenant_id?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "river_settings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      sickness_absence_events: {
        Row: {
          absence_id: string
          action: string
          actor_name: string
          by_self: boolean
          created_at: string
          employee_id: string
          ends_on: string
          id: string
          previous_ends_on: string | null
          previous_starts_on: string | null
          starts_on: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          absence_id: string
          action: string
          actor_name?: string
          by_self: boolean
          created_at?: string
          employee_id: string
          ends_on: string
          id?: string
          previous_ends_on?: string | null
          previous_starts_on?: string | null
          starts_on: string
          tenant_id: string
        }
        Update: {
          absence_id?: string
          action?: string
          actor_name?: string
          by_self?: boolean
          created_at?: string
          employee_id?: string
          ends_on?: string
          id?: string
          previous_ends_on?: string | null
          previous_starts_on?: string | null
          starts_on?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sickness_absence_events_tenant_id_absence_id_fkey"
            columns: ["tenant_id", "absence_id"]
            isOneToOne: false
            referencedRelation: "sickness_absences"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "sickness_absence_events_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "sickness_absence_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      sickness_absences: {
        Row: {
          created_at: string
          employee_id: string
          ends_on: string
          id: string
          recorded_by: string | null
          recorded_for_self: boolean
          request_id: string
          starts_on: string
          status: string
          tenant_id: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          employee_id: string
          ends_on: string
          id?: string
          recorded_by?: string | null
          recorded_for_self: boolean
          request_id: string
          starts_on: string
          status?: string
          tenant_id: string
          updated_at?: string
          version?: number
        }
        Update: {
          created_at?: string
          employee_id?: string
          ends_on?: string
          id?: string
          recorded_by?: string | null
          recorded_for_self?: boolean
          request_id?: string
          starts_on?: string
          status?: string
          tenant_id?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "sickness_absences_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "sickness_absences_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      space_events: {
        Row: {
          author_name: string
          author_user_id: string
          created_at: string
          details: string
          edited_at: string | null
          ends_on: string | null
          id: string
          location: string
          starts_on: string
          tenant_id: string
          time_note: string
          title: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          author_name: string
          author_user_id: string
          created_at?: string
          details?: string
          edited_at?: string | null
          ends_on?: string | null
          id?: string
          location?: string
          starts_on: string
          tenant_id: string
          time_note?: string
          title: string
          updated_at?: string
          version?: number
        }
        Update: {
          author_name?: string
          author_user_id?: string
          created_at?: string
          details?: string
          edited_at?: string | null
          ends_on?: string | null
          id?: string
          location?: string
          starts_on?: string
          tenant_id?: string
          time_note?: string
          title?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "space_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      space_posts: {
        Row: {
          author_name: string
          author_user_id: string
          body: string
          created_at: string
          edited_at: string | null
          id: string
          kind: string
          recognised_employee_id: string | null
          recognised_name: string
          tenant_id: string
          title: string
          updated_at: string
          version: number
        }
        ComputedFields: never
        Insert: {
          author_name: string
          author_user_id: string
          body: string
          created_at?: string
          edited_at?: string | null
          id?: string
          kind: string
          recognised_employee_id?: string | null
          recognised_name?: string
          tenant_id: string
          title: string
          updated_at?: string
          version?: number
        }
        Update: {
          author_name?: string
          author_user_id?: string
          body?: string
          created_at?: string
          edited_at?: string | null
          id?: string
          kind?: string
          recognised_employee_id?: string | null
          recognised_name?: string
          tenant_id?: string
          title?: string
          updated_at?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "space_posts_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "space_posts_tenant_id_recognised_employee_id_fkey"
            columns: ["tenant_id", "recognised_employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      tenant_calendar_settings: {
        Row: {
          holiday_region: string | null
          holidays_from: string | null
          holidays_refreshed_at: string | null
          holidays_refreshed_by: string | null
          holidays_to: string | null
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          holiday_region?: string | null
          holidays_from?: string | null
          holidays_refreshed_at?: string | null
          holidays_refreshed_by?: string | null
          holidays_to?: string | null
          tenant_id: string
          updated_at?: string
        }
        Update: {
          holiday_region?: string | null
          holidays_from?: string | null
          holidays_refreshed_at?: string | null
          holidays_refreshed_by?: string | null
          holidays_to?: string | null
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tenant_calendar_settings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenant_dashboard_settings: {
        Row: {
          config: NonNullable<Json>
          created_at: string
          created_by: string | null
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          config?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          config?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "tenant_dashboard_settings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenant_leave_policies: {
        Row: {
          birthday_leave: boolean
          created_at: string
          created_by: string | null
          full_time_days: number
          half_days: boolean
          service_extra_days: number
          service_max_days: number
          service_step_years: number
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
          year_start_month: number
        }
        ComputedFields: never
        Insert: {
          birthday_leave?: boolean
          created_at?: string
          created_by?: string | null
          full_time_days?: number
          half_days?: boolean
          service_extra_days?: number
          service_max_days?: number
          service_step_years?: number
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
          year_start_month?: number
        }
        Update: {
          birthday_leave?: boolean
          created_at?: string
          created_by?: string | null
          full_time_days?: number
          half_days?: boolean
          service_extra_days?: number
          service_max_days?: number
          service_step_years?: number
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
          year_start_month?: number
        }
        Relationships: [
          {
            foreignKeyName: "tenant_leave_policies_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenant_memberships: {
        Row: {
          activated_at: string | null
          commercial_access: boolean
          created_at: string
          created_by: string | null
          email: string
          id: string
          invited_at: string
          invited_by: string | null
          role: Database["public"]["Enums"]["tenant_role"]
          status: Database["public"]["Enums"]["membership_status"]
          tenant_id: string
          updated_at: string
          updated_by: string | null
          user_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          activated_at?: string | null
          commercial_access?: boolean
          created_at?: string
          created_by?: string | null
          email: string
          id?: string
          invited_at?: string
          invited_by?: string | null
          role: Database["public"]["Enums"]["tenant_role"]
          status?: Database["public"]["Enums"]["membership_status"]
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          user_id: string
          version?: number
        }
        Update: {
          activated_at?: string | null
          commercial_access?: boolean
          created_at?: string
          created_by?: string | null
          email?: string
          id?: string
          invited_at?: string
          invited_by?: string | null
          role?: Database["public"]["Enums"]["tenant_role"]
          status?: Database["public"]["Enums"]["membership_status"]
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          user_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "tenant_memberships_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenant_modules: {
        Row: {
          changed_at: string
          changed_by: string | null
          enabled: boolean
          module_id: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          changed_by?: string | null
          enabled?: boolean
          module_id: string
          tenant_id: string
        }
        Update: {
          changed_at?: string
          changed_by?: string | null
          enabled?: boolean
          module_id?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tenant_modules_module_id_fkey"
            columns: ["module_id"]
            isOneToOne: false
            referencedRelation: "modules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tenant_modules_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenant_proposal_templates: {
        Row: {
          created_at: string
          template: string
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          template: string
          tenant_id: string
        }
        Update: {
          created_at?: string
          template?: string
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tenant_proposal_templates_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenant_readiness_settings: {
        Row: {
          config: NonNullable<Json>
          created_at: string
          created_by: string | null
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          config?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          config?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "tenant_readiness_settings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenant_signing_settings: {
        Row: {
          docusign_enabled: boolean
          tenant_id: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          docusign_enabled?: boolean
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          docusign_enabled?: boolean
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tenant_signing_settings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      tenants: {
        Row: {
          accent_colour: string
          base_currency: string
          brand_colour: string
          business_name: string
          created_at: string
          created_by: string | null
          date_format: string
          default_appearance: string
          default_weekly_hours: number[]
          display_name: string
          id: string
          is_demo: boolean
          logo_dark_path: string | null
          logo_path: string | null
          owner_user_id: string | null
          project_prefix: string
          status: Database["public"]["Enums"]["tenant_status"]
          timezone: string
          updated_at: string
          updated_by: string | null
          version: number
          week_starts_on: string
        }
        ComputedFields: never
        Insert: {
          accent_colour?: string
          base_currency?: string
          brand_colour?: string
          business_name: string
          created_at?: string
          created_by?: string | null
          date_format?: string
          default_appearance?: string
          default_weekly_hours?: number[]
          display_name: string
          id?: string
          is_demo?: boolean
          logo_dark_path?: string | null
          logo_path?: string | null
          owner_user_id?: string | null
          project_prefix?: string
          status?: Database["public"]["Enums"]["tenant_status"]
          timezone?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
          week_starts_on?: string
        }
        Update: {
          accent_colour?: string
          base_currency?: string
          brand_colour?: string
          business_name?: string
          created_at?: string
          created_by?: string | null
          date_format?: string
          default_appearance?: string
          default_weekly_hours?: number[]
          display_name?: string
          id?: string
          is_demo?: boolean
          logo_dark_path?: string | null
          logo_path?: string | null
          owner_user_id?: string | null
          project_prefix?: string
          status?: Database["public"]["Enums"]["tenant_status"]
          timezone?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
          week_starts_on?: string
        }
        Relationships: []
      }
      timesheet_events: {
        Row: {
          action: string
          actor_email: string | null
          actor_id: string | null
          detail: NonNullable<Json>
          id: number
          occurred_at: string
          tenant_id: string
          timesheet_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_email?: string | null
          actor_id?: string | null
          detail?: NonNullable<Json>
          id?: never
          occurred_at?: string
          tenant_id: string
          timesheet_id: string
        }
        Update: {
          action?: string
          actor_email?: string | null
          actor_id?: string | null
          detail?: NonNullable<Json>
          id?: never
          occurred_at?: string
          tenant_id?: string
          timesheet_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "timesheet_events_tenant_id_timesheet_id_fkey"
            columns: ["tenant_id", "timesheet_id"]
            isOneToOne: false
            referencedRelation: "timesheets"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      timesheet_lines: {
        Row: {
          activity: string
          actual_hours: number
          client_narrative: string
          created_at: string
          created_by: string | null
          id: string
          internal_category: string | null
          kind: string
          planned_hours: number | null
          private_note: string
          project_id: string | null
          source_allocation_id: string | null
          tenant_id: string
          timesheet_id: string
          updated_at: string
          updated_by: string | null
          version: number
          work_date: string
        }
        ComputedFields: never
        Insert: {
          activity?: string
          actual_hours?: number
          client_narrative?: string
          created_at?: string
          created_by?: string | null
          id?: string
          internal_category?: string | null
          kind: string
          planned_hours?: number | null
          private_note?: string
          project_id?: string | null
          source_allocation_id?: string | null
          tenant_id: string
          timesheet_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
          work_date: string
        }
        Update: {
          activity?: string
          actual_hours?: number
          client_narrative?: string
          created_at?: string
          created_by?: string | null
          id?: string
          internal_category?: string | null
          kind?: string
          planned_hours?: number | null
          private_note?: string
          project_id?: string | null
          source_allocation_id?: string | null
          tenant_id?: string
          timesheet_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
          work_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "timesheet_lines_tenant_id_project_id_fkey"
            columns: ["tenant_id", "project_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "timesheet_lines_tenant_id_timesheet_id_fkey"
            columns: ["tenant_id", "timesheet_id"]
            isOneToOne: false
            referencedRelation: "timesheets"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      timesheets: {
        Row: {
          created_at: string
          created_by: string | null
          decided_at: string | null
          decided_by: string | null
          employee_id: string
          generated_at: string | null
          id: string
          return_reason: string | null
          self_approval_reason: string | null
          self_approved: boolean
          status: string
          submitted_at: string | null
          submitted_by: string | null
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
          week_start: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          decided_at?: string | null
          decided_by?: string | null
          employee_id: string
          generated_at?: string | null
          id?: string
          return_reason?: string | null
          self_approval_reason?: string | null
          self_approved?: boolean
          status?: string
          submitted_at?: string | null
          submitted_by?: string | null
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          version?: number
          week_start: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          decided_at?: string | null
          decided_by?: string | null
          employee_id?: string
          generated_at?: string | null
          id?: string
          return_reason?: string | null
          self_approval_reason?: string | null
          self_approved?: boolean
          status?: string
          submitted_at?: string | null
          submitted_by?: string | null
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
          week_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "timesheets_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "timesheets_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      training_records: {
        Row: {
          completed_on: string | null
          created_at: string
          created_by: string | null
          employee_id: string
          expires_on: string | null
          id: string
          kind: string
          notes: string
          provider: string
          status: string
          target_on: string | null
          tenant_id: string
          title: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          completed_on?: string | null
          created_at?: string
          created_by?: string | null
          employee_id: string
          expires_on?: string | null
          id?: string
          kind?: string
          notes?: string
          provider?: string
          status?: string
          target_on?: string | null
          tenant_id: string
          title: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          completed_on?: string | null
          created_at?: string
          created_by?: string | null
          employee_id?: string
          expires_on?: string | null
          id?: string
          kind?: string
          notes?: string
          provider?: string
          status?: string
          target_on?: string | null
          tenant_id?: string
          title?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "training_records_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "training_records_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      user_preferences: {
        Row: {
          appearance: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          appearance: string
          updated_at?: string
          user_id: string
        }
        Update: {
          appearance?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      workflow_guidance: {
        Row: {
          content: NonNullable<Json>
          created_at: string
          created_by: string | null
          id: string
          stage: string
          tenant_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          content: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          id?: string
          stage: string
          tenant_id: string
          version: number
        }
        Update: {
          content?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          id?: string
          stage?: string
          tenant_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "workflow_guidance_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      working_patterns: {
        Row: {
          created_at: string
          created_by: string | null
          effective_from: string
          employee_id: string
          fri_hours: number
          id: string
          mon_hours: number
          sat_hours: number
          sun_hours: number
          tenant_id: string
          thu_hours: number
          tue_hours: number
          updated_at: string
          updated_by: string | null
          version: number
          wed_hours: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          effective_from: string
          employee_id: string
          fri_hours?: number
          id?: string
          mon_hours?: number
          sat_hours?: number
          sun_hours?: number
          tenant_id: string
          thu_hours?: number
          tue_hours?: number
          updated_at?: string
          updated_by?: string | null
          version?: number
          wed_hours?: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          effective_from?: string
          employee_id?: string
          fri_hours?: number
          id?: string
          mon_hours?: number
          sat_hours?: number
          sun_hours?: number
          tenant_id?: string
          thu_hours?: number
          tue_hours?: number
          updated_at?: string
          updated_by?: string | null
          version?: number
          wed_hours?: number
        }
        Relationships: [
          {
            foreignKeyName: "working_patterns_tenant_id_employee_id_fkey"
            columns: ["tenant_id", "employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      xero_assents: {
        Row: {
          assented_at: string
          content_sha256: string
          id: string
          policy_version: string
          tenant_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          assented_at?: string
          content_sha256: string
          id?: string
          policy_version: string
          tenant_id: string
          user_id: string
        }
        Update: {
          assented_at?: string
          content_sha256?: string
          id?: string
          policy_version?: string
          tenant_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "xero_assents_policy_version_fkey"
            columns: ["policy_version"]
            isOneToOne: false
            referencedRelation: "xero_policy_versions"
            referencedColumns: ["version"]
          },
          {
            foreignKeyName: "xero_assents_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      xero_audit_events: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          id: number
          outcome: string
          policy_version: string | null
          request_count: number | null
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          id?: never
          outcome: string
          policy_version?: string | null
          request_count?: number | null
          tenant_id: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          id?: never
          outcome?: string
          policy_version?: string | null
          request_count?: number | null
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "xero_audit_events_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      xero_cash_selections: {
        Row: {
          amount_due: number
          contact_name: string
          due_date: string | null
          expected_date: string | null
          id: string
          invoice_number: string
          removed_at: string | null
          removed_by: string | null
          request_id: string
          selected_at: string
          selected_by: string | null
          tenant_id: string
          total: number
          version: number
          xero_invoice_id: string
          xero_tenant_id: string
        }
        ComputedFields: never
        Insert: {
          amount_due: number
          contact_name?: string
          due_date?: string | null
          expected_date?: string | null
          id?: string
          invoice_number?: string
          removed_at?: string | null
          removed_by?: string | null
          request_id: string
          selected_at?: string
          selected_by?: string | null
          tenant_id: string
          total: number
          version?: number
          xero_invoice_id: string
          xero_tenant_id: string
        }
        Update: {
          amount_due?: number
          contact_name?: string
          due_date?: string | null
          expected_date?: string | null
          id?: string
          invoice_number?: string
          removed_at?: string | null
          removed_by?: string | null
          request_id?: string
          selected_at?: string
          selected_by?: string | null
          tenant_id?: string
          total?: number
          version?: number
          xero_invoice_id?: string
          xero_tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "xero_cash_selections_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      xero_connections: {
        Row: {
          authorised_at: string
          authorised_by: string | null
          candidates: NonNullable<Json>
          current_run_id: string | null
          last_error: string | null
          last_error_at: string | null
          last_success_at: string | null
          scopes: string
          selected_at: string | null
          status: string
          tenant_id: string
          updated_at: string
          write_opt_in_at: string | null
          write_opt_in_by: string | null
          xero_connection_id: string | null
          xero_tenant_id: string | null
          xero_tenant_name: string | null
          xero_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          authorised_at?: string
          authorised_by?: string | null
          candidates?: NonNullable<Json>
          current_run_id?: string | null
          last_error?: string | null
          last_error_at?: string | null
          last_success_at?: string | null
          scopes?: string
          selected_at?: string | null
          status?: string
          tenant_id: string
          updated_at?: string
          write_opt_in_at?: string | null
          write_opt_in_by?: string | null
          xero_connection_id?: string | null
          xero_tenant_id?: string | null
          xero_tenant_name?: string | null
          xero_user_id?: string | null
        }
        Update: {
          authorised_at?: string
          authorised_by?: string | null
          candidates?: NonNullable<Json>
          current_run_id?: string | null
          last_error?: string | null
          last_error_at?: string | null
          last_success_at?: string | null
          scopes?: string
          selected_at?: string | null
          status?: string
          tenant_id?: string
          updated_at?: string
          write_opt_in_at?: string | null
          write_opt_in_by?: string | null
          xero_connection_id?: string | null
          xero_tenant_id?: string | null
          xero_tenant_name?: string | null
          xero_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "xero_connections_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      xero_contact_links: {
        Row: {
          client_id: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
          xero_contact_id: string
          xero_contact_name: string
        }
        ComputedFields: never
        Insert: {
          client_id: string
          tenant_id: string
          updated_at?: string
          updated_by?: string | null
          xero_contact_id: string
          xero_contact_name: string
        }
        Update: {
          client_id?: string
          tenant_id?: string
          updated_at?: string
          updated_by?: string | null
          xero_contact_id?: string
          xero_contact_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "xero_contact_links_tenant_id_client_id_fkey"
            columns: ["tenant_id", "client_id"]
            isOneToOne: true
            referencedRelation: "clients"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "xero_contact_links_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      xero_invoice_pushes: {
        Row: {
          attempts: number
          confirmed_by: string | null
          created_at: string
          draft_id: string
          id: string
          last_error: string | null
          payload_hash: string
          release_reason: string | null
          status: string
          tenant_id: string
          total: number
          updated_at: string
          xero_invoice_id: string | null
          xero_invoice_number: string | null
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          confirmed_by?: string | null
          created_at?: string
          draft_id: string
          id?: string
          last_error?: string | null
          payload_hash: string
          release_reason?: string | null
          status?: string
          tenant_id: string
          total: number
          updated_at?: string
          xero_invoice_id?: string | null
          xero_invoice_number?: string | null
        }
        Update: {
          attempts?: number
          confirmed_by?: string | null
          created_at?: string
          draft_id?: string
          id?: string
          last_error?: string | null
          payload_hash?: string
          release_reason?: string | null
          status?: string
          tenant_id?: string
          total?: number
          updated_at?: string
          xero_invoice_id?: string | null
          xero_invoice_number?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "xero_invoice_pushes_tenant_id_draft_id_fkey"
            columns: ["tenant_id", "draft_id"]
            isOneToOne: false
            referencedRelation: "invoice_drafts"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      xero_invoice_snapshots: {
        Row: {
          amount_credited: number
          amount_due: number
          amount_paid: number
          contact_name: string
          currency: string
          due_date: string | null
          id: string
          invoice_number: string
          issue_date: string | null
          run_id: string
          status: string
          tenant_id: string
          total: number
          xero_invoice_id: string
        }
        ComputedFields: never
        Insert: {
          amount_credited: number
          amount_due: number
          amount_paid: number
          contact_name?: string
          currency?: string
          due_date?: string | null
          id?: string
          invoice_number?: string
          issue_date?: string | null
          run_id: string
          status: string
          tenant_id: string
          total: number
          xero_invoice_id: string
        }
        Update: {
          amount_credited?: number
          amount_due?: number
          amount_paid?: number
          contact_name?: string
          currency?: string
          due_date?: string | null
          id?: string
          invoice_number?: string
          issue_date?: string | null
          run_id?: string
          status?: string
          tenant_id?: string
          total?: number
          xero_invoice_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "xero_invoice_snapshots_run_fk"
            columns: ["tenant_id", "run_id"]
            isOneToOne: false
            referencedRelation: "xero_sync_runs"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      xero_limits: {
        Row: {
          blocked_until: string | null
          cooldown_until: string | null
          daily_budget: number
          lease_id: string | null
          lease_until: string | null
          tenant_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          blocked_until?: string | null
          cooldown_until?: string | null
          daily_budget?: number
          lease_id?: string | null
          lease_until?: string | null
          tenant_id: string
          updated_at?: string
        }
        Update: {
          blocked_until?: string | null
          cooldown_until?: string | null
          daily_budget?: number
          lease_id?: string | null
          lease_until?: string | null
          tenant_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "xero_limits_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      xero_oauth_states: {
        Row: {
          created_at: string
          expires_at: string
          mode: string
          redirect_uri: string
          state_hash: string
          tenant_id: string
          used_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at: string
          mode?: string
          redirect_uri: string
          state_hash: string
          tenant_id: string
          used_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          mode?: string
          redirect_uri?: string
          state_hash?: string
          tenant_id?: string
          used_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "xero_oauth_states_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      xero_payment_snapshots: {
        Row: {
          amount: number
          id: string
          payment_date: string | null
          reference: string
          run_id: string
          tenant_id: string
          xero_invoice_id: string
          xero_payment_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          id?: string
          payment_date?: string | null
          reference?: string
          run_id: string
          tenant_id: string
          xero_invoice_id: string
          xero_payment_id: string
        }
        Update: {
          amount?: number
          id?: string
          payment_date?: string | null
          reference?: string
          run_id?: string
          tenant_id?: string
          xero_invoice_id?: string
          xero_payment_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "xero_payment_snapshots_run_fk"
            columns: ["tenant_id", "run_id"]
            isOneToOne: false
            referencedRelation: "xero_sync_runs"
            referencedColumns: ["tenant_id", "id"]
          },
        ]
      }
      xero_pilot_assents: {
        Row: {
          assented_at: string
          content_sha256: string
          id: string
          policy_version: string
          tenant_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          assented_at?: string
          content_sha256: string
          id?: string
          policy_version: string
          tenant_id: string
          user_id: string
        }
        Update: {
          assented_at?: string
          content_sha256?: string
          id?: string
          policy_version?: string
          tenant_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "xero_pilot_assents_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "xero_pilot_assents_version_business"
            columns: ["policy_version", "tenant_id"]
            isOneToOne: false
            referencedRelation: "xero_pilot_policy_versions"
            referencedColumns: ["version", "tenant_id"]
          },
        ]
      }
      xero_pilot_connections: {
        Row: {
          access_expires_at: string
          access_token_enc: string
          authorised_at: string
          last_error: string | null
          last_error_at: string | null
          last_read_at: string | null
          refresh_lock_until: string | null
          refresh_token_enc: string
          rotated_at: string | null
          scopes: string
          tenant_id: string
          user_id: string
          xero_connection_id: string
          xero_tenant_id: string
          xero_user_id: string
        }
        ComputedFields: never
        Insert: {
          access_expires_at: string
          access_token_enc: string
          authorised_at?: string
          last_error?: string | null
          last_error_at?: string | null
          last_read_at?: string | null
          refresh_lock_until?: string | null
          refresh_token_enc: string
          rotated_at?: string | null
          scopes?: string
          tenant_id: string
          user_id: string
          xero_connection_id: string
          xero_tenant_id: string
          xero_user_id?: string
        }
        Update: {
          access_expires_at?: string
          access_token_enc?: string
          authorised_at?: string
          last_error?: string | null
          last_error_at?: string | null
          last_read_at?: string | null
          refresh_lock_until?: string | null
          refresh_token_enc?: string
          rotated_at?: string | null
          scopes?: string
          tenant_id?: string
          user_id?: string
          xero_connection_id?: string
          xero_tenant_id?: string
          xero_user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "xero_pilot_connections_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      xero_pilot_policy_versions: {
        Row: {
          content_sha256: string
          published_at: string
          retired_at: string | null
          tenant_id: string
          version: string
        }
        ComputedFields: never
        Insert: {
          content_sha256: string
          published_at?: string
          retired_at?: string | null
          tenant_id: string
          version: string
        }
        Update: {
          content_sha256?: string
          published_at?: string
          retired_at?: string | null
          tenant_id?: string
          version?: string
        }
        Relationships: [
          {
            foreignKeyName: "xero_pilot_policy_versions_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      xero_pilot_states: {
        Row: {
          created_at: string
          expires_at: string
          redirect_uri: string
          state_hash: string
          tenant_id: string
          used_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at: string
          redirect_uri: string
          state_hash: string
          tenant_id: string
          used_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          redirect_uri?: string
          state_hash?: string
          tenant_id?: string
          used_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "xero_pilot_states_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      xero_pnl_assents: {
        Row: {
          assented_at: string
          content_sha256: string
          id: string
          policy_version: string
          tenant_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          assented_at?: string
          content_sha256: string
          id?: string
          policy_version: string
          tenant_id: string
          user_id: string
        }
        Update: {
          assented_at?: string
          content_sha256?: string
          id?: string
          policy_version?: string
          tenant_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "xero_pnl_assents_version"
            columns: ["tenant_id", "policy_version"]
            isOneToOne: false
            referencedRelation: "xero_pnl_policy_versions"
            referencedColumns: ["tenant_id", "version"]
          },
        ]
      }
      xero_pnl_audit_events: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          id: number
          outcome: string
          policy_version: string | null
          request_count: number | null
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          id?: never
          outcome: string
          policy_version?: string | null
          request_count?: number | null
          tenant_id: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          id?: never
          outcome?: string
          policy_version?: string | null
          request_count?: number | null
          tenant_id?: string
        }
        Relationships: []
      }
      xero_pnl_policy_versions: {
        Row: {
          content_sha256: string
          published_at: string
          retired_at: string | null
          tenant_id: string
          version: string
        }
        ComputedFields: never
        Insert: {
          content_sha256: string
          published_at?: string
          retired_at?: string | null
          tenant_id: string
          version: string
        }
        Update: {
          content_sha256?: string
          published_at?: string
          retired_at?: string | null
          tenant_id?: string
          version?: string
        }
        Relationships: []
      }
      xero_policy_versions: {
        Row: {
          content_sha256: string
          published_at: string
          retired_at: string | null
          version: string
        }
        ComputedFields: never
        Insert: {
          content_sha256: string
          published_at?: string
          retired_at?: string | null
          version: string
        }
        Update: {
          content_sha256?: string
          published_at?: string
          retired_at?: string | null
          version?: string
        }
        Relationships: []
      }
      xero_request_usage: {
        Row: {
          hour: string
          requests: number
          tenant_id: string
        }
        ComputedFields: never
        Insert: {
          hour: string
          requests: number
          tenant_id: string
        }
        Update: {
          hour?: string
          requests?: number
          tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "xero_request_usage_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      xero_sync_runs: {
        Row: {
          finished_at: string | null
          id: string
          invoice_count: number
          paid_since: string | null
          payment_count: number
          skipped_other_currency: number
          started_at: string
          started_by: string | null
          status: string
          tenant_id: string
          xero_tenant_id: string
        }
        ComputedFields: never
        Insert: {
          finished_at?: string | null
          id?: string
          invoice_count?: number
          paid_since?: string | null
          payment_count?: number
          skipped_other_currency?: number
          started_at?: string
          started_by?: string | null
          status?: string
          tenant_id: string
          xero_tenant_id: string
        }
        Update: {
          finished_at?: string | null
          id?: string
          invoice_count?: number
          paid_since?: string | null
          payment_count?: number
          skipped_other_currency?: number
          started_at?: string
          started_by?: string | null
          status?: string
          tenant_id?: string
          xero_tenant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "xero_sync_runs_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
      xero_tokens: {
        Row: {
          access_expires_at: string
          access_token_enc: string
          refresh_lock_until: string | null
          refresh_token_enc: string
          rotated_at: string
          tenant_id: string
          version: number
        }
        ComputedFields: never
        Insert: {
          access_expires_at: string
          access_token_enc: string
          refresh_lock_until?: string | null
          refresh_token_enc: string
          rotated_at?: string
          tenant_id: string
          version?: number
        }
        Update: {
          access_expires_at?: string
          access_token_enc?: string
          refresh_lock_until?: string | null
          refresh_token_enc?: string
          rotated_at?: string
          tenant_id?: string
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "xero_tokens_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "xero_connections"
            referencedColumns: ["tenant_id"]
          },
        ]
      }
      xero_write_settings: {
        Row: {
          expense_account_code: string
          tax_type: string
          tenant_id: string
          time_account_code: string
          tracking_category: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          expense_account_code: string
          tax_type: string
          tenant_id: string
          time_account_code: string
          tracking_category?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          expense_account_code?: string
          tax_type?: string
          tenant_id?: string
          time_account_code?: string
          tracking_category?: string
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "xero_write_settings_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: true
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      issued_invoice_balances: {
        Row: {
          cancel_reason: string | null
          cancelled_at: string | null
          client_id: string | null
          client_name: string | null
          created_at: string | null
          draft_id: string | null
          due_date: string | null
          expected_date: string | null
          follow_up_note: string | null
          gross_total: number | null
          id: string | null
          invoice_number: string | null
          issue_date: string | null
          last_received_on: string | null
          note: string | null
          outstanding: number | null
          received: number | null
          source: string | null
          tenant_id: string | null
          version: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "issued_invoices_client_fk"
            columns: ["tenant_id", "client_id"]
            isOneToOne: false
            referencedRelation: "clients"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "issued_invoices_draft_fk"
            columns: ["tenant_id", "draft_id"]
            isOneToOne: false
            referencedRelation: "invoice_drafts"
            referencedColumns: ["tenant_id", "id"]
          },
          {
            foreignKeyName: "issued_invoices_tenant_id_fkey"
            columns: ["tenant_id"]
            isOneToOne: false
            referencedRelation: "tenants"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Functions: {
      absence_calendar: {
        Args: { _from: string; _tenant: string; _to: string }
        Returns: Json
      }
      acknowledge_hr_document: {
        Args: { _assignment: string; _tenant: string; _version: string }
        Returns: undefined
      }
      acknowledge_launch_pack: {
        Args: { _pack: string; _tenant: string }
        Returns: undefined
      }
      activate_my_memberships: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      add_drawing_revision: {
        Args: {
          _file: string
          _file_version: number
          _note?: string
          _purpose?: string
          _record: string
          _revision: string
          _revision_date: string
        }
        Returns: string
      }
      add_employee_with_onboarding: {
        Args: {
          _email: string
          _full_name: string
          _job_title: string
          _probation: boolean
          _request: string
          _start: string
          _tenant: string
          _weeks: number[]
        }
        Returns: Json
      }
      add_hr_document_recipients: {
        Args: { _recipients: string[]; _tenant: string; _version: string }
        Returns: number
      }
      add_member_invitation: {
        Args: {
          _email: string
          _role: Database["public"]["Enums"]["tenant_role"]
          _tenant: string
        }
        Returns: string
      }
      add_shutdown: {
        Args: { _from: string; _name: string; _tenant: string; _to: string }
        Returns: string
      }
      apply_project_template: {
        Args: { _project: string; _template: string }
        Returns: string[]
      }
      appointment_contact_details: {
        Args: { _appointment: string }
        Returns: {
          contact_id: string
          email: string
          name: string
          role: string
          telephone: string
        }[]
      }
      appointment_contact_options: {
        Args: { _appointment: string }
        Returns: {
          id: string
          name: string
        }[]
      }
      appointment_entity_options: {
        Args: { _project: string; _tenant: string }
        Returns: {
          id: string
          name: string
        }[]
      }
      approval_inbox: { Args: { _tenant: string }; Returns: Json }
      approval_summary: { Args: { _tenant: string }; Returns: Json }
      approve_client_onboarding: {
        Args: {
          _confirmed: boolean
          _decision: Json
          _expected_version: number
          _onboarding: string
          _tenant: string
        }
        Returns: Json
      }
      assign_project_number: {
        Args: {
          _expected_version: number
          _number: string
          _project: string
          _tenant: string
        }
        Returns: undefined
      }
      attach_expense_receipt: {
        Args: {
          _expense: string
          _name: string
          _path: string
          _tenant: string
          _version: number
        }
        Returns: number
      }
      auth_login_state: { Args: { _email: string }; Returns: Json }
      auth_user_id_by_email: { Args: { _email: string }; Returns: string }
      availability_blocks: {
        Args: { _from: string; _tenant: string; _to: string }
        Returns: {
          day: string
          employee_id: string
          hours: number
          part: string
        }[]
      }
      bd_access: { Args: { _tenant: string }; Returns: boolean }
      bd_guard: { Args: { _tenant: string }; Returns: undefined }
      billing_blockers: {
        Args: { _from: string; _tenant: string; _to: string }
        Returns: Json
      }
      billing_candidates: {
        Args: { _from: string; _tenant: string; _to: string }
        Returns: Json
      }
      branding_folder_tenant: { Args: { _name: string }; Returns: string }
      calendar_audit: {
        Args: {
          _action: string
          _id: string
          _new: Json
          _old: Json
          _tenant: string
        }
        Returns: undefined
      }
      calendar_booking_clashes: {
        Args: { _tenant: string }
        Returns: {
          bookings: number
          closure: string
          day: string
          hours: number
        }[]
      }
      calendar_closure_name: {
        Args: { _day: string; _tenant: string }
        Returns: string
      }
      can_compare_drawing: {
        Args: { _from: string; _record: string; _to: string }
        Returns: boolean
      }
      can_contribute_project: {
        Args: { _project: string; _tenant: string }
        Returns: boolean
      }
      can_link_appointment_contact: {
        Args: { _appointment: string; _contact: string; _tenant: string }
        Returns: boolean
      }
      can_manage_project: {
        Args: { _project: string; _tenant: string }
        Returns: boolean
      }
      can_read_employee_document_object: {
        Args: { _name: string }
        Returns: boolean
      }
      can_read_hr_document_object: { Args: { _name: string }; Returns: boolean }
      can_read_project_file_object: {
        Args: { _name: string }
        Returns: boolean
      }
      can_view_project: {
        Args: { _project: string; _tenant: string }
        Returns: boolean
      }
      can_write_employee_document_object: {
        Args: { _name: string }
        Returns: boolean
      }
      can_write_hr_document_object: {
        Args: { _name: string }
        Returns: boolean
      }
      can_write_project_file_object: {
        Args: { _name: string }
        Returns: boolean
      }
      cancel_final_invoice: {
        Args: { _final: string; _reason: string; _tenant: string }
        Returns: undefined
      }
      cancel_issued_invoice: {
        Args: {
          _expected_version: number
          _invoice: string
          _reason: string
          _tenant: string
        }
        Returns: undefined
      }
      cancel_leave: {
        Args: {
          _note: string
          _request: string
          _tenant: string
          _version: number
        }
        Returns: undefined
      }
      cancel_sickness: {
        Args: { _absence: string; _tenant: string; _version: number }
        Returns: undefined
      }
      cash_guard: { Args: { _tenant: string }; Returns: undefined }
      cash_money_ok: { Args: { _amount: number }; Returns: boolean }
      cash_position: { Args: { _tenant: string }; Returns: Json }
      cash_today: { Args: { _tenant: string }; Returns: string }
      change_sickness: {
        Args: {
          _absence: string
          _from: string
          _tenant: string
          _to: string
          _version: number
        }
        Returns: undefined
      }
      claim_platform_admin: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      client_cleared: {
        Args: { _id: string; _kind: string; _project: string; _tenant: string }
        Returns: boolean
      }
      client_onboarding_matches: {
        Args: { _onboarding: string; _tenant: string }
        Returns: Json
      }
      client_onboarding_open: { Args: { _token: string }; Returns: Json }
      client_onboarding_submit: {
        Args: { _data: Json; _token: string }
        Returns: string
      }
      client_review_candidates: {
        Args: { _from: string; _project: string; _tenant: string; _to: string }
        Returns: Json
      }
      client_review_decide: {
        Args: {
          _approve: boolean
          _name: string
          _note: string
          _token: string
        }
        Returns: string
      }
      client_review_open: { Args: { _token: string }; Returns: Json }
      client_review_sweep: { Args: { _tenant: string }; Returns: undefined }
      client_worklog: {
        Args: { _from: string; _project?: string; _tenant: string; _to: string }
        Returns: {
          chargeable: boolean
          client_name: string
          client_narrative: string
          hours: number
          line_id: string
          person: string
          project_id: string
          project_name: string
          project_reference: string
          work_date: string
        }[]
      }
      close_commercial: {
        Args: {
          _confirmed: boolean
          _expected_version: number
          _note: string
          _project: string
          _tenant: string
        }
        Returns: number
      }
      close_proposal_signing: {
        Args: {
          _expected_version: number
          _outcome: string
          _reason: string
          _signing: string
          _tenant: string
        }
        Returns: undefined
      }
      closeout_guard: {
        Args: { _expected_version: number; _project: string; _tenant: string }
        Returns: {
          archived_at: string | null
          benchmark: Json | null
          commercial_closed_at: string | null
          commercial_closed_by: string | null
          commercial_note: string
          debrief: NonNullable<Json>
          feedback_note: string
          feedback_requested_on: string | null
          handover: NonNullable<Json>
          project_id: string
          tenant_id: string
          testimonial: string
          testimonial_note: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        SetofOptions: {
          from: "*"
          to: "commission_closeouts"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      commission_advance: {
        Args: {
          _exception: string
          _expected_version: number
          _opportunity: string
          _project: string
          _reason: string
          _tenant: string
          _to: string
        }
        Returns: Json
      }
      commission_benchmark: {
        Args: { _opportunity: string; _project: string; _tenant: string }
        Returns: Json
      }
      commission_benchmark_read: {
        Args: { _project: string; _tenant: string }
        Returns: Json
      }
      commission_benchmarks: { Args: { _tenant: string }; Returns: Json }
      commission_can: {
        Args: { _project: string; _stage: string; _tenant: string }
        Returns: boolean
      }
      commission_checks_missing: {
        Args: { _commission: string; _stage: string; _tenant: string }
        Returns: string[]
      }
      commission_clauses_clean: { Args: { _v: Json }; Returns: Json }
      commission_default_action: { Args: { _stage: string }; Returns: string }
      commission_delivery: {
        Args: { _project: string; _tenant: string }
        Returns: Json
      }
      commission_derived_stage: { Args: { f: Json }; Returns: string }
      commission_ensure: {
        Args: { _opportunity: string; _project: string; _tenant: string }
        Returns: {
          action: string
          action_due: string | null
          action_owner_id: string | null
          created_at: string
          created_by: string | null
          evidence: string
          hold_reason: string
          id: string
          on_hold: boolean
          onboarding_id: string | null
          opportunity_id: string | null
          project_id: string | null
          stage: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        SetofOptions: {
          from: "*"
          to: "commissions"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      commission_facts: {
        Args: {
          _onboarding: string
          _opportunity: string
          _project: string
          _tenant: string
        }
        Returns: Json
      }
      commission_find: {
        Args: { _opportunity: string; _project: string; _tenant: string }
        Returns: {
          action: string
          action_due: string | null
          action_owner_id: string | null
          created_at: string
          created_by: string | null
          evidence: string
          hold_reason: string
          id: string
          on_hold: boolean
          onboarding_id: string | null
          opportunity_id: string | null
          project_id: string | null
          stage: string
          tenant_id: string
          updated_at: string
          updated_by: string | null
          version: number
        }
        SetofOptions: {
          from: "*"
          to: "commissions"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      commission_guard: {
        Args: {
          _expected_version: number
          _tenant: string
          c: Omit<
            Database["public"]["Tables"]["commissions"]["Row"],
            Database["public"]["Tables"]["commissions"]["ComputedFields"]
          >
        }
        Returns: undefined
      }
      commission_handover_answer: {
        Args: { _data: Json; _token: string }
        Returns: string
      }
      commission_handover_file: {
        Args: { _index: number; _token: string }
        Returns: Json
      }
      commission_handover_open: { Args: { _token: string }; Returns: Json }
      commission_hold: {
        Args: {
          _expected_version: number
          _hold: boolean
          _opportunity: string
          _project: string
          _reason: string
          _tenant: string
        }
        Returns: number
      }
      commission_launch_prefill: {
        Args: { _project: string; _tenant: string }
        Returns: Json
      }
      commission_link_onboarding: {
        Args: {
          _expected_version: number
          _onboarding: string
          _opportunity: string
          _tenant: string
        }
        Returns: number
      }
      commission_missing: {
        Args: { _stage: string; f: Json }
        Returns: string[]
      }
      commission_overview: { Args: { _tenant: string }; Returns: Json }
      commission_rate_card_clean: { Args: { _v: Json }; Returns: Json }
      commission_settings_clean: { Args: { _s: Json }; Returns: Json }
      commission_settings_current: { Args: { _tenant: string }; Returns: Json }
      commission_settings_default: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      commission_state: {
        Args: { _opportunity: string; _project: string; _tenant: string }
        Returns: Json
      }
      commission_terms_clean: { Args: { _t: Json }; Returns: Json }
      commission_tick: {
        Args: {
          _done: boolean
          _key: string
          _opportunity: string
          _project: string
          _tenant: string
        }
        Returns: undefined
      }
      commission_update: {
        Args: {
          _action: string
          _due: string
          _evidence: string
          _expected_version: number
          _opportunity: string
          _owner: string
          _project: string
          _tenant: string
        }
        Returns: number
      }
      commission_waivable: { Args: { _key: string }; Returns: boolean }
      company_availability: {
        Args: { _from: string; _tenant: string; _to: string }
        Returns: Json
      }
      complete_client_follow_up: {
        Args: { _activity: string; _expected_version: number; _tenant: string }
        Returns: number
      }
      confirm_invoice_draft: {
        Args: {
          _due_date: string
          _expected_hours: number
          _expected_line_ids: string[]
          _expected_lines: number
          _expected_value: number
          _from: string
          _invoice_date: string
          _note: string
          _overrides: Json
          _po_reference: string
          _project: string
          _request_id: string
          _tenant: string
          _to: string
        }
        Returns: string
      }
      confirm_invoice_numbering: {
        Args: {
          _expected_version: number
          _next_number: number
          _prefix: string
          _tenant: string
        }
        Returns: number
      }
      confirm_next_project_number: {
        Args: {
          _confirmed: boolean
          _expected_version: number
          _next: number
          _tenant: string
        }
        Returns: number
      }
      confirm_opportunity_appointment: {
        Args: {
          _budget_hours: number
          _confirmed: boolean
          _expected_version: number
          _final_fee: number
          _finish_date: string
          _opportunity: string
          _project_name: string
          _request_id: string
          _sector?: string
          _service?: string
          _start_date: string
          _tenant: string
        }
        Returns: string
      }
      create_client_onboarding: {
        Args: {
          _client: string
          _company: string
          _days: number
          _email: string
          _kind: string
          _name: string
          _tenant: string
        }
        Returns: Json
      }
      create_client_review: {
        Args: {
          _days: number
          _expense_ids: string[]
          _from: string
          _line_ids: string[]
          _note: string
          _project: string
          _tenant: string
          _to: string
        }
        Returns: Json
      }
      create_commission_handover: {
        Args: {
          _ask_feedback: boolean
          _confirmed: boolean
          _days: number
          _name: string
          _project: string
          _tenant: string
        }
        Returns: Json
      }
      create_enquiry_onboarding: {
        Args: {
          _company: string
          _days: number
          _email: string
          _name: string
          _opportunity: string
          _tenant: string
        }
        Returns: Json
      }
      create_fee_charge_draft: {
        Args: {
          _charge_ids: string[]
          _due_date: string
          _expected_value: number
          _invoice_date: string
          _note: string
          _po_reference: string
          _project: string
          _request_id: string
          _tenant: string
          _vat_rate: number
        }
        Returns: Json
      }
      create_invoice_batch: {
        Args: {
          _due_date: string
          _invoice_date: string
          _items: Json
          _request_id: string
          _tenant: string
          _vat_rate: number
        }
        Returns: Json
      }
      create_invoice_draft: {
        Args: {
          _due_date: string
          _expected_hours: number
          _expected_lines: number
          _expected_value: number
          _from: string
          _invoice_date: string
          _note: string
          _overrides: Json
          _po_reference: string
          _project: string
          _request_id: string
          _tenant: string
          _to: string
        }
        Returns: string
      }
      crib_card_reset: {
        Args: { _key: string; _tenant: string }
        Returns: undefined
      }
      crib_card_save: {
        Args: {
          _content: Json
          _key: string
          _tenant: string
          _version: number
        }
        Returns: Json
      }
      crib_cards: { Args: { _tenant: string }; Returns: Json }
      crib_content_ok: { Args: { _c: Json }; Returns: boolean }
      current_employee_id: { Args: { _tenant: string }; Returns: string }
      decide_expense: {
        Args: {
          _confirm_self?: boolean
          _decision: string
          _expense: string
          _reason?: string
          _recharge?: number
          _tenant: string
          _version: number
        }
        Returns: number
      }
      decide_leave: {
        Args: {
          _approve: boolean
          _note: string
          _request: string
          _tenant: string
          _version: number
        }
        Returns: undefined
      }
      decide_proposal_signing: {
        Args: {
          _approve: boolean
          _expected_version: number
          _note: string
          _signing: string
          _tenant: string
        }
        Returns: undefined
      }
      decide_timesheet: {
        Args: {
          _confirm_self?: boolean
          _decision: string
          _reason?: string
          _timesheet: string
          _version: number
        }
        Returns: number
      }
      diary_team_days: {
        Args: { _from: string; _tenant: string; _to: string }
        Returns: Json
      }
      drawing_revision_rank: {
        Args: { _code: string; _digits: number; _series: string[] }
        Returns: number
      }
      employee_absent: {
        Args: { _day: string; _employee: string; _tenant: string }
        Returns: boolean
      }
      employee_allocated_to: {
        Args: { _project: string; _tenant: string }
        Returns: boolean
      }
      employee_cv_source: {
        Args: { _employee: string; _tenant: string }
        Returns: Json
      }
      employee_document_path_parts: {
        Args: { _name: string }
        Returns: {
          document_id: string
          employee_id: string
          kind: string
          tenant_id: string
        }[]
      }
      employee_hr_documents: {
        Args: { _employee: string; _tenant: string }
        Returns: Json
      }
      employee_on_project: {
        Args: { _employee: string; _project: string; _tenant: string }
        Returns: boolean
      }
      employee_onboarding: { Args: { _tenant: string }; Returns: Json }
      employee_part_absent_hours: {
        Args: { _day: string; _employee: string; _tenant: string }
        Returns: number
      }
      employee_partial_booking_clash: {
        Args: { _day: string; _employee: string; _tenant: string }
        Returns: boolean
      }
      employee_photo_access: { Args: { _name: string }; Returns: boolean }
      employee_profile_projects: {
        Args: { _employee: string; _tenant: string }
        Returns: Json
      }
      expense_inbox: { Args: { _tenant: string }; Returns: Json }
      expense_receipt_access: {
        Args: { _name: string; _write: boolean }
        Returns: boolean
      }
      fee_access: {
        Args: { _project: string; _tenant: string }
        Returns: boolean
      }
      fee_drafted: {
        Args: { _project: string; _tenant: string }
        Returns: number
      }
      fee_event: {
        Args: {
          _action: string
          _detail: Json
          _project: string
          _tenant: string
          _variation: string
        }
        Returns: undefined
      }
      fee_position: {
        Args: { _project?: string; _tenant: string }
        Returns: Json
      }
      fee_time_rule: {
        Args: { _project: string; _tenant: string }
        Returns: {
          basis: string
          hours_per_day: number
          mode: string
          unit_rate: number
        }[]
      }
      final_invoice_number: {
        Args: { _prefix: string; _seq: number }
        Returns: string
      }
      finalise_proposal: {
        Args: {
          _confirmed: boolean
          _expected: Json
          _expected_version: number
          _opportunity: string
          _path: string
          _request_id: string
          _sha256: string
          _size: number
          _tenant: string
        }
        Returns: string
      }
      finance_admin: { Args: { _tenant: string }; Returns: boolean }
      finance_day_capacity: {
        Args: { _from: string; _tenant: string; _to: string }
        Returns: {
          available: number
          closed: boolean
          day: string
          employee_id: string
          on_leave: boolean
          pattern_hours: number
        }[]
      }
      finance_forecast: {
        Args: { _from?: string; _months?: number; _tenant: string }
        Returns: Json
      }
      finance_utilisation: {
        Args: { _month: string; _tenant: string }
        Returns: Json
      }
      flag_me: { Args: { _tenant: string }; Returns: string }
      generate_final_invoice: {
        Args: {
          _bill_to: string
          _confirm: boolean
          _draft: string
          _expected_gross: number
          _expected_version: number
          _request_id: string
          _tenant: string
          _vat_rate: number
        }
        Returns: Json
      }
      guard_part_absence: {
        Args: {
          _day: string
          _employee: string
          _hours: number
          _row: string
          _tenant: string
        }
        Returns: undefined
      }
      has_commercial_access: { Args: { _tenant: string }; Returns: boolean }
      has_membership: { Args: { _tenant: string }; Returns: boolean }
      has_tenant_role: {
        Args: {
          _roles: Database["public"]["Enums"]["tenant_role"][]
          _tenant: string
        }
        Returns: boolean
      }
      hr_admin: { Args: { _tenant: string }; Returns: boolean }
      hr_can_view: {
        Args: { _employee: string; _tenant: string }
        Returns: boolean
      }
      hr_document_path_parts: {
        Args: { _name: string }
        Returns: {
          document_id: string
          tenant_id: string
          version_id: string
        }[]
      }
      hr_document_recipients_ok: {
        Args: { _recipients: string[]; _tenant: string }
        Returns: undefined
      }
      hr_document_register: { Args: { _tenant: string }; Returns: Json }
      hr_document_version_rows: {
        Args: { _tenant: string }
        Returns: {
          body: Json
          version_id: string
        }[]
      }
      hr_leave_lock: { Args: { _employee: string }; Returns: undefined }
      hr_self: {
        Args: { _employee: string; _tenant: string }
        Returns: boolean
      }
      import_bank_holidays: {
        Args: { _events: Json; _region: string; _tenant: string }
        Returns: Json
      }
      invite_member: {
        Args: {
          _dry_run: boolean
          _email: string
          _employee: string
          _role: Database["public"]["Enums"]["tenant_role"]
          _tenant: string
        }
        Returns: Json
      }
      invoice_check_range: {
        Args: { _from: string; _to: string }
        Returns: undefined
      }
      invoice_draft_money: {
        Args: { _draft: string; _tenant: string; _vat_rate?: number }
        Returns: Json
      }
      invoice_eligible: {
        Args: { _from: string; _tenant: string; _to: string }
        Returns: Json
      }
      invoice_eligible_lines: {
        Args: { _from: string; _project: string; _tenant: string; _to: string }
        Returns: {
          employee_id: string
          employee_name: string
          hours: number
          line_id: string
          narrative: string
          project_id: string
          rate: number
          work_date: string
        }[]
      }
      invoice_export_text_ok: {
        Args: { _max: number; _required: boolean; _value: string }
        Returns: boolean
      }
      invoice_priced_lines: {
        Args: { _from: string; _project: string; _tenant: string; _to: string }
        Returns: {
          day_rate: number
          employee_id: string
          employee_name: string
          hours: number
          hours_per_day: number
          line_id: string
          narrative: string
          project_id: string
          rate: number
          rate_basis: string
          time_blocked: boolean
          value: number
          work_date: string
        }[]
      }
      is_active_member: { Args: { _tenant: string }; Returns: boolean }
      is_platform_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_tenant_admin: { Args: { _tenant: string }; Returns: boolean }
      is_tenant_manager: { Args: { _tenant: string }; Returns: boolean }
      issue_final_invoice: {
        Args: { _final: string; _request_id: string; _tenant: string }
        Returns: string
      }
      issue_hr_document: {
        Args: {
          _acknowledge_by: string
          _document: string
          _employee_document: string
          _expected_versions: number
          _file_name: string
          _kind: string
          _recipients: string[]
          _request: string
          _review_on: string
          _tenant: string
          _title: string
          _version: string
          _version_label: string
        }
        Returns: string
      }
      issue_launch_pack: {
        Args: {
          _content: Json
          _expected_version_no: number
          _project: string
          _tenant: string
        }
        Returns: number
      }
      issue_onboarding_link: {
        Args: { _days: number; _onboarding: string; _tenant: string }
        Returns: Json
      }
      issue_project_report: {
        Args: {
          _expected_version: number
          _file: string
          _file_version: number
          _hash: string
          _note?: string
          _record: string
          _snapshot: Json
        }
        Returns: number
      }
      leave_annual_guard: {
        Args: {
          _days: number
          _employee: string
          _except: string
          _from: string
          _tenant: string
          _to: string
        }
        Returns: undefined
      }
      leave_base: {
        Args: { _employee: string; _tenant: string; _ye: string; _ys: string }
        Returns: Json
      }
      leave_book: {
        Args: {
          _employee: string
          _first: string
          _from: string
          _last: string
          _note: string
          _request: string
          _tenant: string
          _to: string
          _type: string
        }
        Returns: Json
      }
      leave_calendar_conflicts: {
        Args: { _tenant: string }
        Returns: {
          closure: string
          day: string
          employee_id: string
          employee_name: string
          ends_on: string
          hours: number
          request_id: string
          starts_on: string
          status: string
          version: number
        }[]
      }
      leave_check: {
        Args: {
          _employee: string
          _except: string
          _first: string
          _from: string
          _hr: boolean
          _last: string
          _tenant: string
          _to: string
          _type: string
        }
        Returns: Record<string, unknown>
      }
      leave_day_hours: {
        Args: { _employee: string; _from: string; _tenant: string; _to: string }
        Returns: {
          day: string
          has_pattern: boolean
          hours: number
        }[]
      }
      leave_entitlement: {
        Args: {
          _as_of: string
          _day: string
          _employee: string
          _tenant: string
        }
        Returns: Json
      }
      leave_facts: {
        Args: { _employee: string; _tenant: string }
        Returns: Json
      }
      leave_move: {
        Args: {
          _first: string
          _from: string
          _last: string
          _request: string
          _tenant: string
          _to: string
          _version: number
        }
        Returns: Json
      }
      leave_overview: {
        Args: { _employee: string; _on: string; _tenant: string }
        Returns: Json
      }
      leave_part_on: {
        Args: {
          _day: string
          _ends: string
          _first: string
          _last: string
          _starts: string
        }
        Returns: string
      }
      leave_period_for: {
        Args: {
          _employee: string
          _from: string
          _strict: boolean
          _tenant: string
          _to: string
        }
        Returns: string
      }
      leave_policy: { Args: { _tenant: string }; Returns: Json }
      leave_policy_object_ok: {
        Args: { _name: string; _write: boolean }
        Returns: boolean
      }
      leave_reports: { Args: { _tenant: string }; Returns: Json }
      leave_request_days: {
        Args: { _day_hours: Json; _days: number }
        Returns: number
      }
      leave_service: {
        Args: { _as_of: string; _employee: string; _tenant: string }
        Returns: number
      }
      leave_week: {
        Args: { _employee: string; _on: string; _tenant: string }
        Returns: number[]
      }
      leave_year_bounds: {
        Args: { _day: string; _tenant: string }
        Returns: Record<string, unknown>
      }
      library_acknowledge: {
        Args: { _rev: string; _tenant: string }
        Returns: Json
      }
      library_assign: {
        Args: { _doc: string; _patch: Json; _tenant: string; _version: number }
        Returns: Json
      }
      library_can_read: { Args: { _doc: string }; Returns: boolean }
      library_can_read_revision: { Args: { _rev: string }; Returns: boolean }
      library_content_ok: { Args: { _content: Json }; Returns: boolean }
      library_controller: { Args: { _doc: string }; Returns: boolean }
      library_create: {
        Args: {
          _classification: string
          _content: Json
          _request: string
          _tenant: string
          _title: string
          _type: string
        }
        Returns: Json
      }
      library_default_types: { Args: Record<PropertyKey, never>; Returns: Json }
      library_document: {
        Args: { _doc: string; _tenant: string }
        Returns: Json
      }
      library_document_action: {
        Args: {
          _action: string
          _doc: string
          _note: string
          _tenant: string
          _version: number
        }
        Returns: Json
      }
      library_draft_for: {
        Args: { _rev: string; _tenant: string; _version: number }
        Returns: {
          approved_at: string | null
          approved_by: string | null
          change_description: string
          content: NonNullable<Json>
          content_hash: string | null
          created_at: string
          created_by: string
          document_id: string
          file_name: string | null
          file_path: string | null
          file_size: number | null
          id: string
          issued_on: string | null
          published_at: string | null
          published_by: string | null
          rev_no: number
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          submitted_at: string | null
          submitted_by: string | null
          tenant_id: string
          title: string
          updated_at: string
          version: number
        }
        SetofOptions: {
          from: "*"
          to: "library_revisions"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      library_ensure: { Args: { _tenant: string }; Returns: undefined }
      library_insider: { Args: { _doc: string }; Returns: boolean }
      library_log: {
        Args: {
          _action: string
          _detail: Json
          _doc: string
          _rev: string
          _tenant: string
        }
        Returns: undefined
      }
      library_may_create: { Args: { _tenant: string }; Returns: boolean }
      library_member_ok: {
        Args: { _tenant: string; _user: string }
        Returns: boolean
      }
      library_object_ok: {
        Args: { _name: string; _write: boolean }
        Returns: boolean
      }
      library_object_removable: { Args: { _name: string }; Returns: boolean }
      library_overview: { Args: { _tenant: string }; Returns: Json }
      library_person: {
        Args: { _tenant: string; _user: string }
        Returns: string
      }
      library_revision: {
        Args: { _rev: string; _tenant: string }
        Returns: Json
      }
      library_save_draft: {
        Args: {
          _change: string
          _content: Json
          _rev: string
          _tenant: string
          _title: string
          _version: number
        }
        Returns: Json
      }
      library_set_file: {
        Args: {
          _name: string
          _path: string
          _rev: string
          _size: number
          _tenant: string
          _version: number
        }
        Returns: Json
      }
      library_settings_save: {
        Args: {
          _allow: boolean
          _creators: string
          _escalation: number
          _prefix: string
          _reminder: number
          _tenant: string
          _version: number
        }
        Returns: Json
      }
      library_summary: { Args: { _tenant: string }; Returns: Json }
      library_transition: {
        Args: {
          _action: string
          _note: string
          _rev: string
          _tenant: string
          _version: number
        }
        Returns: Json
      }
      library_type_save: {
        Args: {
          _active: boolean
          _code: string
          _external: boolean
          _id: string
          _name: string
          _retention_years: number
          _review_months: number
          _sections: Json
          _tenant: string
        }
        Returns: Json
      }
      line_manager_of: {
        Args: { _employee: string; _kind: string; _tenant: string }
        Returns: boolean
      }
      linked_record_summary: {
        Args: { _record: string }
        Returns: {
          accessible: boolean
          module_id: string
          record_id: string
          reference: string
          restriction: string
          title: string
        }[]
      }
      log_client_activity: {
        Args: {
          _client: string
          _contact?: string
          _follow_up_action?: string
          _follow_up_on?: string
          _follow_up_owner?: string
          _kind: string
          _occurred_on: string
          _opportunity?: string
          _request_id: string
          _summary: string
          _tenant: string
        }
        Returns: string
      }
      log_expense_event: {
        Args: {
          _action: string
          _detail: Json
          _expense: string
          _tenant: string
        }
        Returns: undefined
      }
      log_timesheet_event: {
        Args: {
          _action: string
          _detail: Json
          _tenant: string
          _timesheet: string
        }
        Returns: undefined
      }
      manager_flag_inbox: { Args: { _tenant: string }; Returns: Json }
      member_for_admin: {
        Args: { _membership: string; _tenant: string }
        Returns: {
          activated_at: string | null
          commercial_access: boolean
          created_at: string
          created_by: string | null
          email: string
          id: string
          invited_at: string
          invited_by: string | null
          role: Database["public"]["Enums"]["tenant_role"]
          status: Database["public"]["Enums"]["membership_status"]
          tenant_id: string
          updated_at: string
          updated_by: string | null
          user_id: string
          version: number
        }
        SetofOptions: {
          from: "*"
          to: "tenant_memberships"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      member_reset_target: {
        Args: { _membership: string; _tenant: string }
        Returns: string
      }
      module_enabled: {
        Args: { _module: string; _tenant: string }
        Returns: boolean
      }
      move_expense: {
        Args: {
          _action: string
          _expense: string
          _tenant: string
          _version: number
        }
        Returns: number
      }
      move_fee_variation: {
        Args: {
          _action: string
          _data: Json
          _expected_version: number
          _request_id: string
          _tenant: string
          _variation: string
        }
        Returns: Json
      }
      my_line_manager: { Args: { _tenant: string }; Returns: Json }
      my_manager_flags: { Args: { _tenant: string }; Returns: Json }
      my_project_client_names: {
        Args: { _tenant: string }
        Returns: {
          client_name: string
          project_id: string
        }[]
      }
      my_timesheet_employee: { Args: { _tenant: string }; Returns: string }
      numbering_admin_guard: { Args: { _tenant: string }; Returns: undefined }
      numbering_attach: {
        Args: {
          _expected_version: number
          _number: string
          _project: string
          _tenant: string
        }
        Returns: undefined
      }
      numbering_issue: {
        Args: { _sector: string; _service: string; _tenant: string }
        Returns: string
      }
      numbering_sector_ok: { Args: { _code: string }; Returns: boolean }
      numbering_service_ok: { Args: { _code: string }; Returns: boolean }
      offboarding_close: {
        Args: {
          _id: string
          _status: string
          _tenant: string
          _version: number
        }
        Returns: Json
      }
      offboarding_get: {
        Args: { _employee: string; _tenant: string }
        Returns: Json
      }
      offboarding_item: {
        Args: {
          _done: boolean
          _id: string
          _key: string
          _note: string
          _tenant: string
          _version: number
        }
        Returns: Json
      }
      offboarding_start: {
        Args: { _employee: string; _leaving: string; _tenant: string }
        Returns: Json
      }
      onboarding_date: { Args: { _t: string }; Returns: string }
      onboarding_problem: {
        Args: { _data: Json; _kind: string }
        Returns: string
      }
      open_timesheet: {
        Args: { _generate?: boolean; _tenant: string; _week_start: string }
        Returns: string
      }
      other_active_admins: { Args: { _tenant: string }; Returns: number }
      pc_dates: { Args: { _d: Json }; Returns: Json }
      pc_int: {
        Args: { _k: string; _max: number; _min: number; _o: Json }
        Returns: number
      }
      pc_list: {
        Args: { _max_items: number; _max_len: number; _v: Json; _what: string }
        Returns: Json
      }
      pc_text: {
        Args: { _k: string; _max: number; _o: Json; _required?: boolean }
        Returns: string
      }
      perf_current_manager: {
        Args: { _employee: string; _tenant: string }
        Returns: string
      }
      perf_is_manager: {
        Args: { _employee: string; _tenant: string }
        Returns: boolean
      }
      perf_role: {
        Args: { _employee: string; _tenant: string }
        Returns: string
      }
      perf_shared_with_me: {
        Args: { _employee: string; _shared: string; _tenant: string }
        Returns: boolean
      }
      performance_overview: { Args: { _tenant: string }; Returns: Json }
      performance_person: {
        Args: { _employee: string; _tenant: string }
        Returns: Json
      }
      personal_tasks_access: { Args: { _tenant: string }; Returns: boolean }
      plan_access: { Args: { _tenant: string }; Returns: boolean }
      plan_appendix_snapshot: {
        Args: { _opportunity: string; _tenant: string }
        Returns: Json
      }
      plan_archive: {
        Args: {
          _archived: boolean
          _expected_version: number
          _id: string
          _tenant: string
        }
        Returns: number
      }
      plan_attach_appendix: {
        Args: {
          _expected_version: number
          _page_size: string
          _pages: number
          _path: string
          _programme: string
          _sha256: string
          _size: number
          _tenant: string
        }
        Returns: Json
      }
      plan_can_read: {
        Args: {
          _created_by: string
          _kind: string
          _opportunity: string
          _project: string
          _tenant: string
        }
        Returns: boolean
      }
      plan_can_write: {
        Args: {
          _created_by: string
          _opportunity: string
          _project: string
          _tenant: string
        }
        Returns: boolean
      }
      plan_check_links: {
        Args: {
          _kind: string
          _opportunity: string
          _project: string
          _tenant: string
        }
        Returns: undefined
      }
      plan_content_ok: { Args: { _content: Json }; Returns: boolean }
      plan_create: {
        Args: {
          _content: Json
          _kind: string
          _opportunity: string
          _project: string
          _request_id: string
          _revision: string
          _tenant: string
          _title: string
        }
        Returns: string
      }
      plan_link: {
        Args: {
          _expected_version: number
          _id: string
          _opportunity: string
          _project: string
          _tenant: string
        }
        Returns: number
      }
      plan_locked: {
        Args: { _expected_version: number; _id: string; _tenant: string }
        Returns: {
          archived_at: string | null
          archived_by: string | null
          content: NonNullable<Json>
          created_at: string
          created_by: string
          id: string
          kind: string
          opportunity_id: string | null
          project_id: string | null
          request_id: string
          revision: string
          tenant_id: string
          title: string
          updated_at: string
          updated_by: string
          version: number
        }
        SetofOptions: {
          from: "*"
          to: "plan_programmes"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      plan_note: {
        Args: {
          _action: string
          _category: string
          _id: string
          _table: string
          _tenant: string
          _values: Json
        }
        Returns: undefined
      }
      plan_record_appendix_issue: {
        Args: {
          _opportunity: string
          _revision: string
          _sha256: string
          _tenant: string
        }
        Returns: string
      }
      plan_remove_appendix: {
        Args: { _opportunity: string; _tenant: string }
        Returns: string
      }
      plan_rename: {
        Args: {
          _expected_version: number
          _id: string
          _tenant: string
          _title: string
        }
        Returns: number
      }
      plan_save: {
        Args: {
          _content: Json
          _expected_version: number
          _id: string
          _revision: string
          _tenant: string
          _title: string
        }
        Returns: number
      }
      planner_hidden_bookings: {
        Args: { _from: string; _tenant: string; _to: string }
        Returns: {
          day: string
          employee_id: string
          hours: number
        }[]
      }
      platform_delete_business: {
        Args: { _confirm: string; _tenant: string }
        Returns: Json
      }
      platform_delete_business_run: {
        Args: { _confirm: string; _tenant: string }
        Returns: Json
      }
      platform_deleted_business_files: {
        Args: { _tenant: string }
        Returns: {
          bucket: string
          name: string
        }[]
      }
      platform_tenant_overview: {
        Args: Record<PropertyKey, never>
        Returns: {
          business_name: string
          created_at: string
          display_name: string
          is_demo: boolean
          members_active: number
          modules_enabled: string[]
          owners_active: number
          owners_invited: number
          project_prefix: string
          status: Database["public"]["Enums"]["tenant_status"]
          tenant_id: string
          version: number
        }[]
      }
      programme_integrity_items: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      project_activity: {
        Args: { _limit?: number; _project: string }
        Returns: {
          action: string
          actor_email: string
          category: string
          occurred_at: string
          record_table: string
          summary: string
        }[]
      }
      project_fee_performance: {
        Args: { _project?: string; _tenant: string }
        Returns: {
          agreed_fee: number
          approved_chargeable: number
          approved_hours: number
          approved_non_chargeable: number
          budget_hours: number
          chargeable_value: number
          contribution: number
          first_approved_date: string
          labour_cost: number
          last_approved_date: string
          project_id: string
          project_name: string
          project_reference: string
          project_status: string
          remaining_hours: number
          time_enabled: boolean
          unrated_chargeable_hours: number
          unrated_hours: number
          unrated_people: number
        }[]
      }
      project_file_path_parts: {
        Args: { _name: string }
        Returns: {
          file_id: string
          module_id: string
          project_id: string
          tenant_id: string
        }[]
      }
      project_financials: {
        Args: { _project?: string; _tenant: string }
        Returns: Json
      }
      project_hours_review: {
        Args: { _project?: string; _tenant: string }
        Returns: {
          approved_chargeable: number
          approved_hours: number
          approved_non_chargeable: number
          budget_hours: number
          draft_hours: number
          first_approved_date: string
          last_approved_date: string
          project_id: string
          project_name: string
          project_reference: string
          project_status: string
          remaining_hours: number
          returned_hours: number
          submitted_hours: number
        }[]
      }
      project_labour_signals: {
        Args: { _from?: string; _tenant: string; _to?: string }
        Returns: Json
      }
      project_module_active: {
        Args: { _module: string; _project: string; _tenant: string }
        Returns: boolean
      }
      project_profitability: { Args: { _tenant: string }; Returns: Json }
      project_role_of: {
        Args: { _project: string; _tenant: string }
        Returns: string
      }
      project_scope_manager: {
        Args: { _project: string; _tenant: string }
        Returns: boolean
      }
      proposal_clean: { Args: { _c: Json }; Returns: Json }
      proposal_commission_clean: { Args: { _m: Json }; Returns: Json }
      proposal_commission_lines: { Args: { _m: Json }; Returns: Json }
      proposal_commission_problems: { Args: { _c: Json }; Returns: string[] }
      proposal_final_check: {
        Args: {
          _expected_version: number
          _opportunity: string
          _tenant: string
        }
        Returns: boolean
      }
      proposal_object_ok: { Args: { _name: string }; Returns: boolean }
      proposal_problems: { Args: { _c: Json }; Returns: string[] }
      proposal_revision_code: { Args: { _n: number }; Returns: string }
      proposal_stage_guard: {
        Args: { _opportunity: string; _tenant: string }
        Returns: undefined
      }
      proposal_tender_clean: { Args: { _t: Json }; Returns: Json }
      proposal_tender_lines: { Args: { _t: Json }; Returns: Json }
      proposal_totals: { Args: { _c: Json }; Returns: Json }
      raise_manager_flag: {
        Args: {
          _date: string
          _message: string
          _request_id: string
          _tenant: string
        }
        Returns: string
      }
      recall_timesheet: {
        Args: { _timesheet: string; _version: number }
        Returns: number
      }
      receive_enquiry: {
        Args: {
          _data: Json
          _number?: string
          _request_id: string
          _sector?: string
          _service?: string
          _tenant: string
        }
        Returns: Json
      }
      reconcile_leave_closures: {
        Args: { _request: string; _tenant: string; _version: number }
        Returns: number
      }
      record_invoice_export: {
        Args: {
          _account_code: string
          _confirm_repeat?: boolean
          _draft: string
          _expected_version: number
          _reference: string
          _row_count: number
          _tax_type: string
          _tenant: string
          _total_value: number
          _xero_contact_name: string
          _xero_invoice_number: string
        }
        Returns: Json
      }
      record_invoice_receipt: {
        Args: {
          _amount: number
          _expected_version: number
          _invoice: string
          _note: string
          _received_on: string
          _request_id: string
          _tenant: string
        }
        Returns: string
      }
      record_issued_invoice: {
        Args: {
          _client: string
          _draft: string
          _due_date: string
          _gross_total: number
          _invoice_number: string
          _issue_date: string
          _note: string
          _request_id: string
          _tenant: string
        }
        Returns: string
      }
      record_os_sign_in: { Args: Record<PropertyKey, never>; Returns: number }
      record_probation_decision: {
        Args: {
          _decided_on: string
          _next_review_on: string
          _outcome: string
          _plan: string
          _request: string
          _tenant: string
          _version: number
        }
        Returns: string
      }
      record_project_file_version: {
        Args: {
          _caption?: string
          _file: string
          _file_name: string
          _folder?: string
          _mime: string
          _module: string
          _note?: string
          _path: string
          _project: string
          _size: number
          _tags?: string[]
          _title?: string
        }
        Returns: number
      }
      record_reference_code: { Args: { _module: string }; Returns: string }
      record_sickness: {
        Args: {
          _employee: string
          _from: string
          _request: string
          _tenant: string
          _to: string
        }
        Returns: string
      }
      record_signed_copy: {
        Args: {
          _cert_path: string
          _cert_sha: string
          _expected_version: number
          _signed_name: string
          _signed_on: string
          _signed_path: string
          _signed_sha: string
          _signing: string
          _tenant: string
        }
        Returns: undefined
      }
      record_signing_issue: {
        Args: {
          _expected_version: number
          _issued_on: string
          _note: string
          _reminder_on: string
          _signing: string
          _tenant: string
        }
        Returns: undefined
      }
      record_xero_assent: {
        Args: { _content_sha256: string; _tenant: string; _version: string }
        Returns: string
      }
      record_xero_pilot_assent: {
        Args: {
          _content_sha256: string
          _tenant: string
          _user: string
          _version: string
        }
        Returns: string
      }
      record_xero_pnl_assent: {
        Args: { _content_sha256: string; _tenant: string; _version: string }
        Returns: string
      }
      recruit_date: { Args: { _v: string }; Returns: string }
      recruit_guard: { Args: { _tenant: string }; Returns: undefined }
      recruit_log: {
        Args: {
          _application: string
          _from: string
          _kind: string
          _note: string
          _tenant: string
          _to: string
          _vacancy: string
        }
        Returns: undefined
      }
      recruit_person_ok: {
        Args: { _employee: string; _tenant: string }
        Returns: boolean
      }
      recruitment_application_save: {
        Args: {
          _candidate: string
          _data: Json
          _id: string
          _tenant: string
          _vacancy: string
          _version: number
        }
        Returns: Json
      }
      recruitment_archive: {
        Args: {
          _archive: boolean
          _id: string
          _tenant: string
          _version: number
        }
        Returns: Json
      }
      recruitment_handover: {
        Args: {
          _id: string
          _probation: boolean
          _start: string
          _tenant: string
          _version: number
          _weeks: number[]
        }
        Returns: Json
      }
      recruitment_move: {
        Args: {
          _id: string
          _reason: string
          _stage: string
          _tenant: string
          _version: number
        }
        Returns: Json
      }
      recruitment_object_ok: { Args: { _name: string }; Returns: boolean }
      recruitment_object_removable: {
        Args: { _name: string }
        Returns: boolean
      }
      recruitment_overview: { Args: { _tenant: string }; Returns: Json }
      recruitment_set_cv: {
        Args: {
          _id: string
          _name: string
          _path: string
          _tenant: string
          _version: number
        }
        Returns: Json
      }
      recruitment_vacancy_archive: {
        Args: {
          _archive: boolean
          _id: string
          _tenant: string
          _version: number
        }
        Returns: Json
      }
      recruitment_vacancy_save: {
        Args: { _data: Json; _id: string; _tenant: string; _version: number }
        Returns: Json
      }
      register_employee_document: {
        Args: {
          _document: string
          _effective_on?: string
          _employee: string
          _file_name: string
          _kind: string
          _period_end?: string
          _period_start?: string
          _tenant: string
          _title?: string
        }
        Returns: string
      }
      register_historic_number: {
        Args: {
          _note: string
          _number: number
          _project?: string
          _project_version?: number
          _request_id: string
          _sector: string
          _service: string
          _tenant: string
          _title: string
          _year2: number
        }
        Returns: string
      }
      release_leave_policy_doc: {
        Args: { _tenant: string; _version: number }
        Returns: Json
      }
      remove_employee_rate: {
        Args: { _expected_version: number; _rate: string; _tenant: string }
        Returns: undefined
      }
      remove_historic_number: {
        Args: { _number: string; _reason: string; _tenant: string }
        Returns: undefined
      }
      remove_onboarding_task: {
        Args: { _task: string; _tenant: string; _version: number }
        Returns: undefined
      }
      remove_probation_review: {
        Args: { _review: string; _tenant: string; _version: number }
        Returns: undefined
      }
      remove_shutdown: {
        Args: { _closure: string; _tenant: string }
        Returns: undefined
      }
      remove_xero_cash_selection: {
        Args: { _expected_version: number; _selection: string; _tenant: string }
        Returns: undefined
      }
      request_leave: {
        Args: {
          _first_part?: string
          _from: string
          _last_part?: string
          _note?: string
          _tenant: string
          _to: string
        }
        Returns: string
      }
      resend_member_invitation: {
        Args: { _membership: string; _tenant: string }
        Returns: string
      }
      reserve_opportunity_number: {
        Args: {
          _expected_version: number
          _number?: string
          _opportunity: string
          _sector: string
          _service: string
          _tenant: string
        }
        Returns: string
      }
      resolve_manager_flag: {
        Args: {
          _expected_version: number
          _flag: string
          _note: string
          _tenant: string
        }
        Returns: number
      }
      return_client_onboarding: {
        Args: {
          _days: number
          _expected_version: number
          _note: string
          _onboarding: string
          _tenant: string
        }
        Returns: Json
      }
      reverse_invoice_receipt: {
        Args: {
          _expected_version: number
          _reason: string
          _receipt: string
          _request_id: string
          _reversed_on: string
          _tenant: string
        }
        Returns: string
      }
      review_client_profile_change: {
        Args: { _accept: boolean; _change: string }
        Returns: undefined
      }
      review_commission_terms: {
        Args: { _confirmed: boolean; _tenant: string; _version: number }
        Returns: undefined
      }
      review_comparison_finding: {
        Args: { _amended?: string; _decision: string; _finding: string }
        Returns: string
      }
      review_programme: {
        Args: {
          _approve: boolean
          _checklist: Json
          _expected_version: number
          _note: string
          _record: string
          _tenant: string
        }
        Returns: string
      }
      revoke_client_onboarding: {
        Args: { _onboarding: string; _reason: string; _tenant: string }
        Returns: undefined
      }
      revoke_client_review: {
        Args: { _reason: string; _review: string; _tenant: string }
        Returns: undefined
      }
      revoke_commission_handover: {
        Args: { _handover: string; _reason: string; _tenant: string }
        Returns: undefined
      }
      revoke_member_invitation: {
        Args: { _membership: string; _tenant: string }
        Returns: undefined
      }
      river_access: { Args: { _tenant: string }; Returns: Json }
      river_control_view: { Args: { _tenant: string }; Returns: Json }
      river_library_current: {
        Args: { _docs: string[]; _tenant: string }
        Returns: Json
      }
      river_library_draft: {
        Args: { _doc: string; _tenant: string }
        Returns: Json
      }
      river_library_on: { Args: { _tenant: string }; Returns: boolean }
      river_library_people: { Args: { _tenant: string }; Returns: Json }
      river_library_search: {
        Args: { _query: string; _tenant: string }
        Returns: Json
      }
      river_owner: { Args: { _tenant: string }; Returns: boolean }
      river_set_grant: {
        Args: {
          _scopes: string[]
          _tenant: string
          _user: string
          _version: number
        }
        Returns: undefined
      }
      river_set_library: {
        Args: { _on: boolean; _tenant: string; _user: string }
        Returns: undefined
      }
      river_set_settings: {
        Args: {
          _budget: number
          _input: number
          _off: boolean
          _output: number
          _requests: number
          _tenant: string
          _version: number
        }
        Returns: undefined
      }
      save_cash_outflow: {
        Args: {
          _amount: number
          _description: string
          _expected_version?: number
          _outflow?: string
          _paid_on?: string
          _planned_date: string
          _request_id: string
          _tenant: string
        }
        Returns: string
      }
      save_closeout: {
        Args: {
          _data: Json
          _expected_version: number
          _project: string
          _tenant: string
        }
        Returns: number
      }
      save_closeout_action: {
        Args: {
          _due: string
          _owner: string
          _project: string
          _tenant: string
          _text: string
        }
        Returns: string
      }
      save_commission_settings: {
        Args: { _expected_version: number; _settings: Json; _tenant: string }
        Returns: number
      }
      save_commission_terms: {
        Args: {
          _clauses: Json
          _expected_version: number
          _note: string
          _tenant: string
          _title: string
        }
        Returns: number
      }
      save_development_goal: {
        Args: {
          _employee: string
          _goal: string
          _measure: string
          _objective: string
          _progress: string
          _status: string
          _support: string
          _target_on: string
          _tenant: string
          _training: string
          _version: number
        }
        Returns: string
      }
      save_development_plan: {
        Args: {
          _direction: string
          _employee: string
          _next_steps: string
          _tenant: string
          _version: number
        }
        Returns: undefined
      }
      save_drawing_comparison: {
        Args: {
          _actor: string
          _error: string
          _findings: Json
          _from: string
          _model: string
          _record: string
          _status: string
          _to: string
        }
        Returns: {
          comparison_id: string
          finding_count: number
          new_count: number
        }[]
      }
      save_expense: {
        Args: {
          _data: Json
          _expense: string
          _tenant: string
          _version: number
        }
        Returns: string
      }
      save_fee_charge: {
        Args: {
          _data: Json
          _project: string
          _request_id: string
          _tenant: string
        }
        Returns: string
      }
      save_fee_variation: {
        Args: {
          _data: Json
          _expected_version: number
          _project: string
          _request_id: string
          _tenant: string
          _variation: string
        }
        Returns: Json
      }
      save_leave_checklist: {
        Args: {
          _handover_to: string
          _items: Json
          _request: string
          _tenant: string
        }
        Returns: undefined
      }
      save_leave_policy_doc: {
        Args: {
          _body: string
          _tenant: string
          _title: string
          _version: number
        }
        Returns: Json
      }
      save_meeting: {
        Args: {
          _employee: string
          _held_on: string
          _meeting: string
          _notes: string
          _scheduled_for: string
          _status: string
          _tenant: string
          _type: string
          _version: number
        }
        Returns: string
      }
      save_meeting_action: {
        Args: {
          _action: string
          _description: string
          _done: boolean
          _due_on: string
          _meeting: string
          _owner: string
          _tenant: string
          _version: number
        }
        Returns: string
      }
      save_onboarding_task: {
        Args: {
          _category: string
          _due: string
          _owner: string
          _plan: string
          _stage: string
          _task: string
          _tenant: string
          _title: string
          _version: number
        }
        Returns: string
      }
      save_opportunity: {
        Args: {
          _data: Json
          _expected_version?: number
          _opportunity?: string
          _request_id: string
          _tenant: string
        }
        Returns: string
      }
      save_probation_review: {
        Args: {
          _due: string
          _label: string
          _plan: string
          _review: string
          _tenant: string
          _version: number
        }
        Returns: string
      }
      save_proposal_draft: {
        Args: {
          _content: Json
          _expected_version?: number
          _opportunity: string
          _step?: number
          _tenant: string
        }
        Returns: number
      }
      save_review_feedback: {
        Args: {
          _feedback: string
          _goals: string
          _review: string
          _status: string
          _tenant: string
          _version: number
        }
        Returns: undefined
      }
      save_review_reflection: {
        Args: {
          _reflection: string
          _review: string
          _tenant: string
          _upward: string
          _version: number
        }
        Returns: undefined
      }
      save_timesheet: {
        Args: { _lines: Json; _timesheet: string; _version: number }
        Returns: number
      }
      save_workflow_guidance: {
        Args: {
          _content: Json
          _expected_version: number
          _stage: string
          _tenant: string
        }
        Returns: number
      }
      select_xero_invoices_for_cash: {
        Args: {
          _invoice_ids: string[]
          _request_id: string
          _run: string
          _tenant: string
        }
        Returns: number
      }
      set_cash_opening_balance:
        | {
            Args: {
              _amount: number
              _date: string
              _note: string
              _tenant: string
            }
            Returns: string
          }
        | {
            Args: {
              _amount: number
              _date: string
              _note: string
              _request_id: string
              _tenant: string
            }
            Returns: string
          }
      set_cash_outflow_status: {
        Args: {
          _action: string
          _expected_version: number
          _outflow: string
          _paid_amount: number
          _paid_on: string
          _reason: string
          _tenant: string
        }
        Returns: number
      }
      set_cash_reserve: {
        Args: { _expected_version: number; _reserve: number; _tenant: string }
        Returns: number
      }
      set_client_approval: {
        Args: {
          _expenses: boolean
          _project: string
          _tenant: string
          _time: boolean
        }
        Returns: undefined
      }
      set_closeout_action_done: {
        Args: { _action: string; _done: boolean; _tenant: string }
        Returns: undefined
      }
      set_docusign_enabled: {
        Args: { _enabled: boolean; _tenant: string }
        Returns: undefined
      }
      set_drawing_authorised: {
        Args: { _authorised: boolean; _revision: string }
        Returns: undefined
      }
      set_employee_rate: {
        Args: {
          _annual_productive_hours: number
          _annual_salary: number
          _charge_out_rate: number
          _effective_from: string
          _employee: string
          _employer_ni: number
          _employer_pension: number
          _expected_version?: number
          _note?: string
          _other_costs: number
          _rate?: string
          _tenant: string
        }
        Returns: string
      }
      set_expense_reimbursed: {
        Args: {
          _expense: string
          _paid_on: string
          _reference: string
          _tenant: string
          _version: number
        }
        Returns: number
      }
      set_expense_settings: {
        Args: {
          _recharge: number
          _reimburse: number
          _tenant: string
          _version: number
        }
        Returns: number
      }
      set_fee_agreement: {
        Args: {
          _data: Json
          _expected_version: number
          _project: string
          _tenant: string
        }
        Returns: number
      }
      set_finance_month_costs: {
        Args: {
          _expected_version?: number
          _month: string
          _note?: string
          _other_expenses: number
          _overheads: number
          _tenant: string
        }
        Returns: number
      }
      set_finance_warning_levels: {
        Args: {
          _expected_version: number
          _limit: number
          _tenant: string
          _warn: number
          _watch: number
        }
        Returns: number
      }
      set_invoice_draft_status: {
        Args: {
          _action: string
          _draft: string
          _expected_version: number
          _reason: string
          _tenant: string
        }
        Returns: number
      }
      set_invoice_follow_up: {
        Args: {
          _expected_date: string
          _expected_version: number
          _invoice: string
          _note: string
          _tenant: string
        }
        Returns: number
      }
      set_invoice_settings: {
        Args: {
          _address: string
          _company_number: string
          _expected_version: number
          _legal_name: string
          _payment_details: string
          _tenant: string
          _terms: string
          _vat_number: string
        }
        Returns: number
      }
      set_leave_allowance: {
        Args: {
          _days: number
          _employee: string
          _note: string
          _tenant: string
          _version: number
        }
        Returns: number
      }
      set_leave_facts: {
        Args: {
          _date_of_birth: string
          _employee: string
          _service_start: string
          _tenant: string
          _version: number
        }
        Returns: number
      }
      set_leave_policy: {
        Args: {
          _days: number
          _half_days: boolean
          _tenant: string
          _version: number
          _year_start_month: number
        }
        Returns: number
      }
      set_leave_policy_pdf: {
        Args: {
          _name: string
          _path: string
          _size: number
          _tenant: string
          _version: number
        }
        Returns: Json
      }
      set_leave_rules: {
        Args: {
          _birthday_leave: boolean
          _days: number
          _half_days: boolean
          _service_extra_days: number
          _service_max_days: number
          _service_step_years: number
          _tenant: string
          _version: number
          _year_start_month: number
        }
        Returns: number
      }
      set_leave_year: {
        Args: {
          _days: number
          _employee: string
          _note: string
          _on: string
          _tenant: string
          _version: number
        }
        Returns: string
      }
      set_line_manager: {
        Args: {
          _employee: string
          _leave: boolean
          _manager: string
          _tenant: string
          _timesheets: boolean
          _version: number
        }
        Returns: number
      }
      set_milestone_baseline: {
        Args: {
          _date: string
          _expected_version: number
          _milestone: string
          _reason: string
        }
        Returns: number
      }
      set_onboarding_probation: {
        Args: {
          _plan: string
          _probation: boolean
          _tenant: string
          _version: number
        }
        Returns: undefined
      }
      set_onboarding_task_done: {
        Args: {
          _done: boolean
          _task: string
          _tenant: string
          _version: number
        }
        Returns: undefined
      }
      set_opportunity_stage: {
        Args: {
          _expected_version: number
          _opportunity: string
          _reason: string
          _stage: string
          _tenant: string
        }
        Returns: number
      }
      set_probation_review_held: {
        Args: {
          _held_on: string
          _review: string
          _tenant: string
          _version: number
        }
        Returns: undefined
      }
      set_project_estimate: {
        Args: {
          _data: Json
          _project: string
          _request_id: string
          _tenant: string
        }
        Returns: string
      }
      set_signing_po: {
        Args: {
          _expected_version: number
          _number: string
          _signing: string
          _state: string
          _tenant: string
        }
        Returns: undefined
      }
      set_signing_reminder: {
        Args: {
          _expected_version: number
          _reminder_on: string
          _signing: string
          _tenant: string
        }
        Returns: undefined
      }
      set_xero_cash_expected_date: {
        Args: {
          _expected_date: string
          _expected_version: number
          _selection: string
          _tenant: string
        }
        Returns: number
      }
      set_xero_contact_link: {
        Args: {
          _client: string
          _contact_id: string
          _name: string
          _tenant: string
        }
        Returns: undefined
      }
      set_xero_write_opt_in: {
        Args: { _confirmed: boolean; _on: boolean; _tenant: string }
        Returns: undefined
      }
      set_xero_write_settings: {
        Args: {
          _expense_code: string
          _tax_type: string
          _tenant: string
          _time_code: string
          _tracking: string
          _version: number
        }
        Returns: number
      }
      sharepoint_folder_url_ok: { Args: { _url: string }; Returns: boolean }
      sickness_actor_name: { Args: { _tenant: string }; Returns: string }
      sickness_can_manage: {
        Args: { _absence: string; _tenant: string }
        Returns: boolean
      }
      sickness_check: {
        Args: {
          _employee: string
          _except: string
          _from: string
          _tenant: string
          _to: string
        }
        Returns: undefined
      }
      sickness_records: {
        Args: { _employee: string; _tenant: string }
        Returns: Json
      }
      signing_docusign_abort: {
        Args: { _actor: string; _signing: string; _tenant: string }
        Returns: undefined
      }
      signing_docusign_apply: {
        Args: {
          _actor: string
          _cert_path: string
          _cert_sha: string
          _reason: string
          _signed_on: string
          _signed_path: string
          _signed_sha: string
          _signing: string
          _status: string
          _tenant: string
        }
        Returns: string
      }
      signing_docusign_begin: {
        Args: {
          _actor: string
          _request_id: string
          _signing: string
          _tenant: string
        }
        Returns: Json
      }
      signing_docusign_sent: {
        Args: {
          _actor: string
          _envelope_id: string
          _signing: string
          _tenant: string
        }
        Returns: undefined
      }
      signing_event: {
        Args: {
          _action: string
          _actor: string
          _detail: Json
          _signing: string
          _tenant: string
        }
        Returns: undefined
      }
      signing_file_ok: {
        Args: {
          _path: string
          _s: Omit<
            Database["public"]["Tables"]["proposal_signings"]["Row"],
            Database["public"]["Tables"]["proposal_signings"]["ComputedFields"]
          >
          _sha: string
          _tenant: string
        }
        Returns: boolean
      }
      signing_for_update: {
        Args: { _expected_version: number; _signing: string; _tenant: string }
        Returns: {
          certificate_path: string | null
          certificate_sha256: string | null
          client_name: string
          close_reason: string
          created_at: string
          created_by: string | null
          demo: boolean
          envelope_id: string | null
          envelope_status: string | null
          envelope_synced_at: string | null
          id: string
          issue_note: string
          issued_by: string | null
          issued_on: string | null
          method: string | null
          opportunity_id: string
          po_number: string
          po_state: string
          reference: string | null
          reminder_on: string | null
          request_id: string
          review_note: string
          reviewed_at: string | null
          reviewed_by: string | null
          revision_code: string
          revision_id: string
          send_request_id: string | null
          signed_name: string | null
          signed_on: string | null
          signed_pdf_path: string | null
          signed_pdf_sha256: string | null
          signed_recorded_at: string | null
          signed_recorded_by: string | null
          signer_email: string
          signer_name: string
          status: string
          tenant_id: string
          title: string
          total_pence: number | null
          updated_at: string
          valid_until: string | null
          verified: boolean
          version: number
        }
        SetofOptions: {
          from: "*"
          to: "proposal_signings"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      signing_is_newest: {
        Args: { _revision: string; _tenant: string }
        Returns: boolean
      }
      signing_object_ok: { Args: { _name: string }; Returns: boolean }
      skills_matrix: { Args: { _tenant: string }; Returns: Json }
      space_can_publish: {
        Args: { _kind: string; _tenant: string }
        Returns: boolean
      }
      space_colleagues: {
        Args: { _tenant: string }
        Returns: {
          full_name: string
          id: string
        }[]
      }
      space_founder: { Args: { _tenant: string }; Returns: boolean }
      start_employee_onboarding: {
        Args: {
          _employee: string
          _probation: boolean
          _request: string
          _start: string
          _tenant: string
          _weeks: number[]
        }
        Returns: Json
      }
      start_proposal_signing: {
        Args: {
          _request_id: string
          _revision: string
          _signer_email: string
          _signer_name: string
          _tenant: string
        }
        Returns: string
      }
      start_review: {
        Args: {
          _employee: string
          _quarter: number
          _tenant: string
          _year: number
        }
        Returns: string
      }
      starter_access: {
        Args: { _employee: string; _tenant: string }
        Returns: string
      }
      starter_actor_name: { Args: { _tenant: string }; Returns: string }
      starter_build_plan: {
        Args: {
          _employee: string
          _probation: boolean
          _request: string
          _start: string
          _tenant: string
          _weeks: number[]
        }
        Returns: string
      }
      starter_check_new: {
        Args: {
          _probation: boolean
          _request: string
          _start: string
          _tenant: string
          _weeks: number[]
        }
        Returns: undefined
      }
      starter_event: {
        Args: {
          _action: string
          _detail: string
          _plan: string
          _tenant: string
        }
        Returns: undefined
      }
      starter_today: { Args: { _tenant: string }; Returns: string }
      submit_client_profile_change: {
        Args: {
          _client: string
          _group: string
          _name: string
          _profile: Json
          _reason: string
          _version: number
        }
        Returns: string
      }
      submit_timesheet: {
        Args: { _timesheet: string; _version: number }
        Returns: number
      }
      tenant_today: { Args: { _tenant: string }; Returns: string }
      training_matrix: { Args: { _tenant: string }; Returns: Json }
      update_fee_charge: {
        Args: {
          _action: string
          _charge: string
          _data: Json
          _expected_version: number
          _tenant: string
        }
        Returns: number
      }
      verify_client_profile: {
        Args: { _client: string; _source: string; _version: number }
        Returns: undefined
      }
      void_employee_document: {
        Args: { _document: string; _reason: string; _tenant: string }
        Returns: undefined
      }
      withdraw_leave: {
        Args: { _request: string; _tenant: string; _version: number }
        Returns: undefined
      }
      workflow_guidance_clean: { Args: { _c: Json }; Returns: Json }
      workflow_guidance_current: { Args: { _tenant: string }; Returns: Json }
      workflow_guidance_default: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      workflow_guidance_for: {
        Args: { _stage: string; _tenant: string }
        Returns: Json
      }
      workflow_stage_no: { Args: { _stage: string }; Returns: number }
      workload_forecast: { Args: { _tenant: string }; Returns: Json }
      xero_activate_run: {
        Args: {
          _invoices: number
          _payments: number
          _run: string
          _skipped: number
          _tenant: string
        }
        Returns: undefined
      }
      xero_audit_write: {
        Args: {
          _action: string
          _actor: string
          _outcome: string
          _requests: number
          _tenant: string
        }
        Returns: undefined
      }
      xero_cash_items: {
        Args: { _tenant: string }
        Returns: {
          amount_credited: number
          amount_due: number
          amount_paid: number
          contact_name: string
          due_date: string
          expected_date: string
          id: string
          invoice_number: string
          state: string
          total: number
          version: number
          xero_invoice_id: string
        }[]
      }
      xero_disconnect_purge: { Args: { _tenant: string }; Returns: Json }
      xero_gate: { Args: { _tenant: string }; Returns: Json }
      xero_named_reader: { Args: { _tenant: string }; Returns: boolean }
      xero_note_rate_limit: {
        Args: { _retry_after: number; _tenant: string }
        Returns: undefined
      }
      xero_owner_guard: { Args: { _tenant: string }; Returns: undefined }
      xero_pilot_policy_gate: { Args: { _tenant: string }; Returns: Json }
      xero_pnl_audit_write: {
        Args: {
          _action: string
          _actor: string
          _outcome: string
          _requests: number
          _tenant: string
        }
        Returns: undefined
      }
      xero_pnl_gate: { Args: { _tenant: string }; Returns: Json }
      xero_push_begin: {
        Args: {
          _draft: string
          _expected_version: number
          _payload_hash: string
          _tenant: string
          _total: number
          _user: string
        }
        Returns: Json
      }
      xero_push_finish: {
        Args: {
          _error: string
          _invoice_id: string
          _number: string
          _push: string
          _status: string
        }
        Returns: undefined
      }
      xero_push_release: {
        Args: { _push: string; _reason: string; _tenant: string }
        Returns: undefined
      }
      xero_refresh_begin: {
        Args: { _min_requests: number; _tenant: string }
        Returns: string
      }
      xero_refresh_end: {
        Args: {
          _lease: string
          _outcome: string
          _retry_after: number
          _tenant: string
        }
        Returns: boolean
      }
      xero_requests_reserve: {
        Args: { _enforce: boolean; _lease: string; _n: number; _tenant: string }
        Returns: number
      }
      xero_write_ready: { Args: { _tenant: string }; Returns: boolean }
    }
    Enums: {
      membership_status: "invited" | "active" | "suspended" | "removed"
      project_status: "draft" | "active" | "on_hold" | "completed" | "archived"
      tenant_role: "owner_admin" | "resource_manager" | "employee"
      tenant_status: "active" | "suspended"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      membership_status: ["invited", "active", "suspended", "removed"],
      project_status: ["draft", "active", "on_hold", "completed", "archived"],
      tenant_role: ["owner_admin", "resource_manager", "employee"],
      tenant_status: ["active", "suspended"],
    },
  },
} as const
