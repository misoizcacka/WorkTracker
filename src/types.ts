export interface Employee {
  id: string;
  full_name: string;
  email: string;
  phone_number: string | null;
  employee_number: string | null; // Human-readable employee ID for payroll (e.g., "1001", "E-0042")
  role: 'worker' | 'manager' | 'owner';
  status: 'pending' | 'active' | 'disabled';
  avatar_url: string | null;
  public_avatar_url?: string | null; // NEW: Full renderable URL
  reporting_to: string | null; // Changed to string | null
  created_at: string;
  company_id: string; // New: Add company_id
}

export interface Invite {
  id: string;
  full_name: string;
  email: string;
  role: 'worker' | 'manager';
  status: 'pending' | 'accepted' | 'expired';
  token: string; // Re-added token
  invite_code?: string | null;
  created_at: string;
  expires_at?: string | null;
  used?: boolean;
  company_id: string; // New: Add company_id
  company_name: string; // NEW: Add company_name
  employee_id?: string | null;
  accepted_at?: string | null;
  reporting_to?: string | null;
}

export interface Project {
  id: string;
  name: string;
  address: string;
  status: 'active' | 'closed';
  location: {
    latitude: number;
    longitude: number;
  };
  lastModified: string;
  photos: string[]; // Supabase URLs
  explanation: string;
  color: string;
  check_in_radius: number; // meters, default 150
}

export interface CommonLocation {
  id: string;
  name: string;
  address: string | null;
  company_id: string;
  latitude: number | null;
  longitude: number | null;
  created_at: string;
}

// A single step in a worker's sequence for a day
export interface AssignmentStep {
  type: 'project' | 'common_location';
  ref_id: string; // The ID of the project or common_location
  id: string; // unique id for the step
  index: string; // Sparse index for ordering (e.g., "a0", "a1", "b0")
  start_time?: string | null;
}

// Represents a single row in the new normalized worker_assignments table
export interface AssignmentRecord {
  id: string; // UUID of this record (the assignment step itself)
  company_id: string;
  worker_id: string;
  assigned_date: string; // YYYY-MM-DD
  sort_key: string; // Fractional index for ordering
  ref_id: string; // The ID of the project or common_location
  ref_type: 'project' | 'common_location';
  start_time?: string | null;
  created_at: string;
  created_by: string;
  synced?: boolean; // New: 0 for false, 1 for true in SQLite
}

// A processed version of a step for the UI, with full data
export type ProcessedAssignmentStep = {
    id: string;
    sort_key: string; // Renamed from index
    ref_id: string; // Added from AssignmentRecord
    ref_type: 'project' | 'common_location'; // Added from AssignmentRecord
    start_time?: string | null;
} & (
    | {
        type: 'project';
        project?: Project;
      }
    | {
        type: 'common_location';
        location?: CommonLocation;
      }
);

export type AssignmentStatus = 'active' | 'completed' | 'next' | 'pending';

export type ProcessedAssignmentStepWithStatus = ProcessedAssignmentStep & {
  status: AssignmentStatus;
};

export interface HourlyRate {
  id: string;
  company_id: string;
  employee_id: string;
  hourly_rate: number;
  effective_from: string; // ISO timestamp — this rate applies from this point forward
  created_by: string;
  created_at: string;
}

export interface WorkSession {
  id: string; // uuid
  created_at: string; // timestamp with time zone
  company_id: string; // uuid
  worker_id: string; // uuid
  assignment_id: string; // uuid
  start_time: string; // timestamp with time zone
  end_time: string | null; // timestamp with time zone, nullable
  total_break_minutes: number; // Stored in DB
  correction_minutes: number; // NEW: Stored in DB, for adjustments
  check_in_method?: 'manual' | 'auto'; // 'auto' = started by automatic check-in (geofence)
  check_out_method?: 'manual' | 'auto'; // 'auto' = ended by automatic check-out (left the last site)
  synced?: boolean; // New: 0 for false, 1 for true in SQLite
  worker_assignments?: AssignmentRecord;
}

export type TimeOffType = 
  | 'sick_leave'
  | 'vacation'
  | 'public_holiday'
  | 'parental_leave'
  | 'medical_appointment'
  | 'unpaid_leave'
  | 'other';

export type TimeOffStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface TimeOffRecord {
  id: string; // uuid
  company_id: string; // uuid
  worker_id: string; // uuid
  group_id?: string; // uuid - shared by all days of one absence
  time_off_type: TimeOffType;
  date: string; // DATE (YYYY-MM-DD)
  hours: number; // decimal(5,2) - hours to pay
  start_time?: string | null; // TIME - optional for partial days
  end_time?: string | null; // TIME - optional for partial days
  reason?: string | null; // Worker's reason
  notes?: string | null; // Manager's notes
  status: TimeOffStatus;
  reviewed_by?: string | null; // uuid - manager who approved/rejected
  reviewed_at?: string | null; // timestamp
  created_at: string; // timestamp
  updated_at: string; // timestamp
}
