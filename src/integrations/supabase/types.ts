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
      account_transfers: {
        Row: {
          amount: number
          created_at: string
          date: string
          from_account_id: string
          id: string
          notes: string
          savings_goal_id: string | null
          to_account_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          date?: string
          from_account_id: string
          id?: string
          notes?: string
          savings_goal_id?: string | null
          to_account_id: string
          user_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          date?: string
          from_account_id?: string
          id?: string
          notes?: string
          savings_goal_id?: string | null
          to_account_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "account_transfers_from_account_id_user_id_fkey"
            columns: ["from_account_id", "user_id"]
            isOneToOne: false
            referencedRelation: "financial_accounts"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "account_transfers_savings_goal_id_user_id_fkey"
            columns: ["savings_goal_id", "user_id"]
            isOneToOne: false
            referencedRelation: "savings_goals"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "account_transfers_to_account_id_user_id_fkey"
            columns: ["to_account_id", "user_id"]
            isOneToOne: false
            referencedRelation: "financial_accounts"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      ai_chat_messages: {
        Row: {
          content: string
          created_at: string
          id: string
          role: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          id?: string
          role: string
          user_id: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          role?: string
          user_id?: string
        }
        Relationships: []
      }
      ai_token_usage: {
        Row: {
          action: string
          completion_tokens: number
          created_at: string
          id: string
          prompt_tokens: number
          total_tokens: number
          user_id: string
        }
        Insert: {
          action: string
          completion_tokens?: number
          created_at?: string
          id?: string
          prompt_tokens?: number
          total_tokens?: number
          user_id: string
        }
        Update: {
          action?: string
          completion_tokens?: number
          created_at?: string
          id?: string
          prompt_tokens?: number
          total_tokens?: number
          user_id?: string
        }
        Relationships: []
      }
      ai_insights_cache: {
        Row: {
          content: string
          focus: string
          generated_at: string
          id: string
          language: string
          period: string
          user_id: string
        }
        Insert: {
          content?: string
          focus: string
          generated_at?: string
          id?: string
          language: string
          period: string
          user_id: string
        }
        Update: {
          content?: string
          focus?: string
          generated_at?: string
          id?: string
          language?: string
          period?: string
          user_id?: string
        }
        Relationships: []
      }
      ai_user_memories: {
        Row: {
          created_at: string
          id: string
          memory: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          memory: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          memory?: string
          user_id?: string
        }
        Relationships: []
      }
      budget_categories: {
        Row: {
          category: string
          created_at: string
          current: number | null
          end_date: string | null
          icon: string | null
          id: string
          limit_amount: number
          linked_id: string | null
          linked_type: string | null
          month: number | null
          period: string
          start_date: string | null
          updated_at: string
          user_id: string
          week: number | null
          year: number | null
        }
        ComputedFields: never
        Insert: {
          category: string
          created_at?: string
          current?: number | null
          end_date?: string | null
          icon?: string | null
          id?: string
          limit_amount: number
          linked_id?: string | null
          linked_type?: string | null
          month?: number | null
          period?: string
          start_date?: string | null
          updated_at?: string
          user_id: string
          week?: number | null
          year?: number | null
        }
        Update: {
          category?: string
          created_at?: string
          current?: number | null
          end_date?: string | null
          icon?: string | null
          id?: string
          limit_amount?: number
          linked_id?: string | null
          linked_type?: string | null
          month?: number | null
          period?: string
          start_date?: string | null
          updated_at?: string
          user_id?: string
          week?: number | null
          year?: number | null
        }
        Relationships: []
      }
      conversation_participants: {
        Row: {
          conversation_id: string
          id: string
          joined_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          conversation_id: string
          id?: string
          joined_at?: string | null
          user_id: string
        }
        Update: {
          conversation_id?: string
          id?: string
          joined_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversation_participants_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      conversations: {
        Row: {
          created_at: string | null
          id: string
          name: string | null
          type: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          id?: string
          name?: string | null
          type: string
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          id?: string
          name?: string | null
          type?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      expense_entries: {
        Row: {
          account_id: string | null
          amount: number
          category: string
          created_at: string | null
          custom_category: string | null
          date: string
          goal_id: string | null
          id: string
          linked_note_id: string | null
          notes: string | null
          payment_mode: string
          subcategory: string
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          account_id?: string | null
          amount: number
          category: string
          created_at?: string | null
          custom_category?: string | null
          date: string
          goal_id?: string | null
          id?: string
          linked_note_id?: string | null
          notes?: string | null
          payment_mode: string
          subcategory: string
          updated_at?: string | null
          user_id: string
        }
        Update: {
          account_id?: string | null
          amount?: number
          category?: string
          created_at?: string | null
          custom_category?: string | null
          date?: string
          goal_id?: string | null
          id?: string
          linked_note_id?: string | null
          notes?: string | null
          payment_mode?: string
          subcategory?: string
          updated_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "expense_entries_account_owner_fkey"
            columns: ["account_id", "user_id"]
            isOneToOne: false
            referencedRelation: "financial_accounts"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "expense_entries_goal_id_fkey"
            columns: ["goal_id"]
            isOneToOne: false
            referencedRelation: "savings_goals"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expense_entries_linked_note_id_fkey"
            columns: ["linked_note_id"]
            isOneToOne: false
            referencedRelation: "notes"
            referencedColumns: ["id"]
          },
        ]
      }
      financial_accounts: {
        Row: {
          account_type: string
          bank_name: string
          branch_name: string | null
          created_at: string
          id: string
          ifsc_code: string | null
          is_active: boolean
          is_default: boolean
          last_four: string | null
          name: string
          opening_balance: number
          opening_balance_date: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          account_type: string
          bank_name: string
          branch_name?: string | null
          created_at?: string
          id?: string
          ifsc_code?: string | null
          is_active?: boolean
          is_default?: boolean
          last_four?: string | null
          name: string
          opening_balance?: number
          opening_balance_date?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          account_type?: string
          bank_name?: string
          branch_name?: string | null
          created_at?: string
          id?: string
          ifsc_code?: string | null
          is_active?: boolean
          is_default?: boolean
          last_four?: string | null
          name?: string
          opening_balance?: number
          opening_balance_date?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      income_entries: {
        Row: {
          account_id: string | null
          amount: number
          category: string
          created_at: string | null
          custom_category: string | null
          date: string
          id: string
          notes: string | null
          payment_mode: string
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          account_id?: string | null
          amount: number
          category: string
          created_at?: string | null
          custom_category?: string | null
          date: string
          id?: string
          notes?: string | null
          payment_mode: string
          updated_at?: string | null
          user_id: string
        }
        Update: {
          account_id?: string | null
          amount?: number
          category?: string
          created_at?: string | null
          custom_category?: string | null
          date?: string
          id?: string
          notes?: string | null
          payment_mode?: string
          updated_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "income_entries_account_owner_fkey"
            columns: ["account_id", "user_id"]
            isOneToOne: false
            referencedRelation: "financial_accounts"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      investment_entries: {
        Row: {
          created_at: string | null
          current: number | null
          custom_type: string | null
          date: string
          id: string
          initial_invested: number
          invested: number
          linked_note_id: string | null
          name: string
          notes: string | null
          type: string
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string | null
          current?: number | null
          custom_type?: string | null
          date: string
          id?: string
          initial_invested: number
          invested: number
          linked_note_id?: string | null
          name: string
          notes?: string | null
          type: string
          updated_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string | null
          current?: number | null
          custom_type?: string | null
          date?: string
          id?: string
          initial_invested?: number
          invested?: number
          linked_note_id?: string | null
          name?: string
          notes?: string | null
          type?: string
          updated_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "investment_entries_linked_note_id_fkey"
            columns: ["linked_note_id"]
            isOneToOne: false
            referencedRelation: "notes"
            referencedColumns: ["id"]
          },
        ]
      }
      investment_transactions: {
        Row: {
          account_id: string | null
          amount: number
          created_at: string
          date: string
          id: string
          investment_id: string
          linked_note_id: string | null
          notes: string | null
          profit_loss: number | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          account_id?: string | null
          amount: number
          created_at?: string
          date?: string
          id?: string
          investment_id: string
          linked_note_id?: string | null
          notes?: string | null
          profit_loss?: number | null
          updated_at?: string
          user_id: string
        }
        Update: {
          account_id?: string | null
          amount?: number
          created_at?: string
          date?: string
          id?: string
          investment_id?: string
          linked_note_id?: string | null
          notes?: string | null
          profit_loss?: number | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "investment_transactions_account_owner_fkey"
            columns: ["account_id", "user_id"]
            isOneToOne: false
            referencedRelation: "financial_accounts"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "investment_transactions_linked_note_id_fkey"
            columns: ["linked_note_id"]
            isOneToOne: false
            referencedRelation: "notes"
            referencedColumns: ["id"]
          },
        ]
      }
      investment_asset_details: {
        Row: {
          created_at: string
          investment_id: string
          is_legacy_tracking: boolean
          purity: string | null
          unit_label: string
          user_id: string
        }
        Insert: {
          created_at?: string
          investment_id: string
          is_legacy_tracking?: boolean
          purity?: string | null
          unit_label: string
          user_id: string
        }
        Update: {
          created_at?: string
          investment_id?: string
          is_legacy_tracking?: boolean
          purity?: string | null
          unit_label?: string
          user_id?: string
        }
        Relationships: []
      }
      investment_asset_events: {
        Row: {
          annual_interest_rate: number | null
          compounding_frequency: string | null
          created_at: string
          date: string
          event_type: string
          fees: number
          id: string
          investment_id: string
          maturity_date: string | null
          notes: string | null
          quantity: number | null
          taxes: number
          total_value: number | null
          unit_price: number | null
          user_id: string
        }
        Insert: {
          annual_interest_rate?: number | null
          compounding_frequency?: string | null
          created_at?: string
          date: string
          event_type: string
          fees?: number
          id?: string
          investment_id: string
          maturity_date?: string | null
          notes?: string | null
          quantity?: number | null
          taxes?: number
          total_value?: number | null
          unit_price?: number | null
          user_id: string
        }
        Update: {
          annual_interest_rate?: number | null
          compounding_frequency?: string | null
          created_at?: string
          date?: string
          event_type?: string
          fees?: number
          id?: string
          investment_id?: string
          maturity_date?: string | null
          notes?: string | null
          quantity?: number | null
          taxes?: number
          total_value?: number | null
          unit_price?: number | null
          user_id?: string
        }
        Relationships: []
      }
      messages: {
        Row: {
          content: string
          conversation_id: string
          created_at: string | null
          id: string
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          content: string
          conversation_id: string
          created_at?: string | null
          id?: string
          updated_at?: string | null
          user_id: string
        }
        Update: {
          content?: string
          conversation_id?: string
          created_at?: string | null
          id?: string
          updated_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      notes: {
        Row: {
          amount: number
          category: string
          created_at: string
          due_date: string
          id: string
          is_completed: boolean
          notes: string | null
          priority: string
          reminder: string | null
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          category: string
          created_at?: string
          due_date: string
          id?: string
          is_completed?: boolean
          notes?: string | null
          priority?: string
          reminder?: string | null
          title: string
          updated_at?: string
          user_id: string
        }
        Update: {
          amount?: number
          category?: string
          created_at?: string
          due_date?: string
          id?: string
          is_completed?: boolean
          notes?: string | null
          priority?: string
          reminder?: string | null
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      notification_preferences: {
        Row: {
          budgets: boolean
          daily: boolean
          daily_time: string
          hide_amounts: boolean
          monthly: boolean
          quiet_hours: boolean
          reminders: boolean
          savings_investment: boolean
          timezone: string
          updated_at: string
          user_id: string
          weekly: boolean
        }
        ComputedFields: never
        Insert: {
          budgets?: boolean
          daily?: boolean
          daily_time?: string
          hide_amounts?: boolean
          monthly?: boolean
          quiet_hours?: boolean
          reminders?: boolean
          savings_investment?: boolean
          timezone?: string
          updated_at?: string
          user_id: string
          weekly?: boolean
        }
        Update: {
          budgets?: boolean
          daily?: boolean
          daily_time?: string
          hide_amounts?: boolean
          monthly?: boolean
          quiet_hours?: boolean
          reminders?: boolean
          savings_investment?: boolean
          timezone?: string
          updated_at?: string
          user_id?: string
          weekly?: boolean
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          display_name: string | null
          email: string | null
          id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          display_name?: string | null
          email?: string | null
          id?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          display_name?: string | null
          email?: string | null
          id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      push_send_log: {
        Row: {
          dedupe_key: string
          id: string
          sent_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          dedupe_key: string
          id?: string
          sent_at?: string
          user_id: string
        }
        Update: {
          dedupe_key?: string
          id?: string
          sent_at?: string
          user_id?: string
        }
        Relationships: []
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          id: string
          p256dh: string
          updated_at: string
          user_agent: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          id?: string
          p256dh: string
          updated_at?: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          id?: string
          p256dh?: string
          updated_at?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: []
      }
      savings_goals: {
        Row: {
          completed_date: string | null
          created_at: string | null
          current: number | null
          date: string
          id: string
          name: string
          notes: string | null
          status: string
          target: number
          updated_at: string | null
          used_amount: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          completed_date?: string | null
          created_at?: string | null
          current?: number | null
          date: string
          id?: string
          name: string
          notes?: string | null
          status?: string
          target: number
          updated_at?: string | null
          used_amount?: number
          user_id: string
        }
        Update: {
          completed_date?: string | null
          created_at?: string | null
          current?: number | null
          date?: string
          id?: string
          name?: string
          notes?: string | null
          status?: string
          target?: number
          updated_at?: string | null
          used_amount?: number
          user_id?: string
        }
        Relationships: []
      }
      savings_transactions: {
        Row: {
          account_id: string | null
          account_transfer_id: string | null
          amount: number
          created_at: string | null
          date: string
          id: string
          linked_note_id: string | null
          notes: string | null
          savings_goal_id: string
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          account_id?: string | null
          account_transfer_id?: string | null
          amount: number
          created_at?: string | null
          date?: string
          id?: string
          linked_note_id?: string | null
          notes?: string | null
          savings_goal_id: string
          updated_at?: string | null
          user_id: string
        }
        Update: {
          account_id?: string | null
          account_transfer_id?: string | null
          amount?: number
          created_at?: string | null
          date?: string
          id?: string
          linked_note_id?: string | null
          notes?: string | null
          savings_goal_id?: string
          updated_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "savings_transactions_account_owner_fkey"
            columns: ["account_id", "user_id"]
            isOneToOne: false
            referencedRelation: "financial_accounts"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "savings_transactions_account_transfer_owner_fkey"
            columns: ["account_transfer_id", "user_id"]
            isOneToOne: false
            referencedRelation: "account_transfers"
            referencedColumns: ["id", "user_id"]
          },
          {
            foreignKeyName: "savings_transactions_linked_note_id_fkey"
            columns: ["linked_note_id"]
            isOneToOne: false
            referencedRelation: "notes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "savings_transactions_savings_goal_id_fkey"
            columns: ["savings_goal_id"]
            isOneToOne: false
            referencedRelation: "savings_goals"
            referencedColumns: ["id"]
          },
        ]
      }
      user_preferences: {
        Row: {
          ai_memory_enabled: boolean
          budget_alerts: boolean
          created_at: string
          id: string
          language: string
          push_notifications: boolean
          theme: string
          updated_at: string
          user_id: string
          weekly_reports: boolean
        }
        ComputedFields: never
        Insert: {
          ai_memory_enabled?: boolean
          budget_alerts?: boolean
          created_at?: string
          id?: string
          language?: string
          push_notifications?: boolean
          theme?: string
          updated_at?: string
          user_id: string
          weekly_reports?: boolean
        }
        Update: {
          ai_memory_enabled?: boolean
          budget_alerts?: boolean
          created_at?: string
          id?: string
          language?: string
          push_notifications?: boolean
          theme?: string
          updated_at?: string
          user_id?: string
          weekly_reports?: boolean
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      user_subscriptions: {
        Row: {
          billing_interval: "monthly" | "quarterly" | null
          created_at: string
          plan: "free" | "standard" | "premium"
          user_id: string
        }
        Insert: {
          billing_interval?: "monthly" | "quarterly" | null
          created_at?: string
          plan?: "free" | "standard" | "premium"
          user_id: string
        }
        Update: {
          billing_interval?: "monthly" | "quarterly" | null
          created_at?: string
          plan?: "free" | "standard" | "premium"
          user_id?: string
        }
        Relationships: []
      }
      user_feature_overrides: {
        Row: {
          feature_key: string
          is_enabled: boolean | null
          is_unlimited: boolean | null
          monthly_limit: number | null
          record_limit: number | null
          updated_at: string
          user_id: string
        }
        Insert: {
          feature_key: string
          is_enabled?: boolean | null
          is_unlimited?: boolean | null
          monthly_limit?: number | null
          record_limit?: number | null
          updated_at?: string
          user_id: string
        }
        Update: {
          feature_key?: string
          is_enabled?: boolean | null
          is_unlimited?: boolean | null
          monthly_limit?: number | null
          record_limit?: number | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      subscription_features: {
        Row: {
          availability: "available" | "coming_soon"
          category: string
          created_at: string
          description: string
          feature_key: string
          is_active: boolean
          name: string
          sort_order: number
          updated_at: string
        }
        Insert: {
          availability?: "available" | "coming_soon"
          category?: string
          created_at?: string
          description?: string
          feature_key: string
          is_active?: boolean
          name: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          availability?: "available" | "coming_soon"
          category?: string
          created_at?: string
          description?: string
          feature_key?: string
          is_active?: boolean
          name?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      subscription_plan_features: {
        Row: {
          counting_method: string
          feature_key: string
          is_enabled: boolean
          is_included: boolean
          is_unlimited: boolean
          monthly_limit: number | null
          plan: "free" | "standard" | "premium"
          record_limit: number | null
        }
        Insert: {
          counting_method?: string
          feature_key: string
          is_enabled?: boolean
          is_included?: boolean
          is_unlimited?: boolean
          monthly_limit?: number | null
          plan: "free" | "standard" | "premium"
          record_limit?: number | null
        }
        Update: {
          counting_method?: string
          feature_key?: string
          is_enabled?: boolean
          is_included?: boolean
          is_unlimited?: boolean
          monthly_limit?: number | null
          plan?: "free" | "standard" | "premium"
          record_limit?: number | null
        }
        Relationships: []
      }
      subscription_plan_prices: {
        Row: {
          discount_percent: number
          discount_duration_days: number
          monthly_price_inr: number | null
          plan: "free" | "standard" | "premium"
          billing_period_months: number
          updated_at: string
        }
        Insert: {
          discount_percent?: number
          discount_duration_days?: number
          monthly_price_inr?: number | null
          plan: "free" | "standard" | "premium"
          billing_period_months?: number
          updated_at?: string
        }
        Update: {
          discount_percent?: number
          discount_duration_days?: number
          monthly_price_inr?: number | null
          plan?: "free" | "standard" | "premium"
          billing_period_months?: number
          updated_at?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      admin_overview: { Args: Record<PropertyKey, never>; Returns: Json }
      create_investment_asset_details: {
        Args: {
          target_investment_id: string
          target_is_legacy_tracking: boolean
          target_purity: string | null
          target_unit_label: string
        }
        Returns: undefined
      }
      delete_investment: {
        Args: { target_investment_id: string }
        Returns: undefined
      }
      refresh_investment_asset_totals: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      is_admin: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      create_conversation_with_participants: {
        Args: { p_type: string; p_user1_id: string; p_user2_id: string }
        Returns: string
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_conversation_participant: {
        Args: { conversation_uuid: string; user_uuid: string }
        Returns: boolean
      }
      search_users_by_name: {
        Args: { current_user_id: string; search_query: string }
        Returns: {
          display_name: string
          id: string
          user_id: string
        }[]
      }
      record_investment_asset_event: {
        Args: {
          target_annual_interest_rate: number | null
          target_compounding_frequency: string | null
          target_current_after: number
          target_date: string
          target_event_type: string
          target_fees: number
          target_invested_after: number
          target_investment_id: string
          target_maturity_date: string | null
          target_notes: string | null
          target_quantity: number | null
          target_taxes: number
          target_total_value: number | null
          target_unit_price: number | null
        }
        Returns: string
      }
      set_default_financial_account: {
        Args: { p_account_id: string }
        Returns: undefined
      }
      user_is_in_conversation: {
        Args: { conversation_uuid: string; user_uuid: string }
        Returns: boolean
      }
      withdraw_from_investment: {
        Args: {
          proceeds_amount: number
          target_investment_id: string
          withdrawal_date: string
        }
        Returns: number
      }
    }
    Enums: {
      app_role: "admin" | "moderator" | "user"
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
      app_role: ["admin", "moderator", "user"],
    },
  },
} as const
