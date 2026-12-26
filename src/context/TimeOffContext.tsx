import React, { createContext, useState, useEffect, useContext, ReactNode } from 'react';
import { supabase } from '../utils/supabase';
import { TimeOffRecord, TimeOffType } from '../types';
import { useSession } from './AuthContext';
import { Alert } from 'react-native';
import Toast from 'react-native-toast-message';

interface TimeOffContextType {
  timeOffRecords: TimeOffRecord[];
  isLoading: boolean;
  createTimeOffRecord: (record: Omit<TimeOffRecord, 'id' | 'created_at' | 'updated_at' | 'company_id'>) => Promise<TimeOffRecord | null>;
  updateTimeOffRecord: (id: string, updates: Partial<TimeOffRecord>) => Promise<boolean>;
  deleteTimeOffRecord: (id: string) => Promise<boolean>;
  fetchTimeOffRecords: (startDate?: string, endDate?: string) => Promise<void>;
  /** Creates one record per date in one transaction. Throws on error. */
  createTimeOffGroup: (input: CreateTimeOffGroupInput) => Promise<CreateTimeOffGroupResult>;
  /** Updates every day of an absence on or after fromDate (older days are locked). Throws on error. */
  updateTimeOffGroup: (groupId: string, updates: Partial<TimeOffRecord>, fromDate: string) => Promise<void>;
  /** Deletes every day of an absence on or after fromDate (older days are locked). Throws on error. */
  deleteTimeOffGroup: (groupId: string, fromDate: string) => Promise<void>;
  fetchTimeOffForWorker: (workerId: string, startDate: string, endDate: string) => Promise<TimeOffRecord[]>;
}

export interface CreateTimeOffGroupInput {
  workerId: string;
  dates: string[]; // YYYY-MM-DD
  type: TimeOffType;
  hours: number;
  reason?: string | null;
  notes?: string | null;
}

export interface CreateTimeOffGroupResult {
  groupId: string;
  created: string[];
  skipped: string[];
}

const TimeOffContext = createContext<TimeOffContextType | undefined>(undefined);

export const TimeOffProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { userCompanyId } = useSession();
  const [timeOffRecords, setTimeOffRecords] = useState<TimeOffRecord[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  // Fetch all time off records for the company (optional date range)
  const fetchTimeOffRecords = React.useCallback(async (startDate?: string, endDate?: string) => {
    if (!userCompanyId) return;
    
    setIsLoading(true);
    try {
      let query = supabase
        .from('time_off_records')
        .select('*')
        .eq('company_id', userCompanyId);

      if (startDate) {
        query = query.gte('date', startDate);
      }
      if (endDate) {
        query = query.lte('date', endDate);
      }

      const { data, error } = await query.order('date', { ascending: false });

      if (error) throw error;
      setTimeOffRecords(data || []);
    } catch (error: any) {
      console.error('Error fetching time off records:', error);
      Alert.alert('Error', error.message || 'Failed to fetch time off records');
    } finally {
      setIsLoading(false);
    }
  }, [userCompanyId]);

  // Fetch time off records for a specific worker and date range
  const fetchTimeOffForWorker = React.useCallback(async (workerId: string, startDate: string, endDate: string): Promise<TimeOffRecord[]> => {
    if (!userCompanyId) return [];
    
    try {
      const { data, error } = await supabase
        .from('time_off_records')
        .select('*')
        .eq('company_id', userCompanyId)
        .eq('worker_id', workerId)
        .gte('date', startDate)
        .lte('date', endDate)
        .order('date', { ascending: true });

      if (error) throw error;
      return data || [];
    } catch (error: any) {
      console.error('Error fetching time off for worker:', error);
      return [];
    }
  }, [userCompanyId]);

  // Create a new time off record
  const createTimeOffRecord = React.useCallback(async (
    record: Omit<TimeOffRecord, 'id' | 'created_at' | 'updated_at' | 'company_id'>
  ): Promise<TimeOffRecord | null> => {
    if (!userCompanyId) {
      Alert.alert('Error', 'Company ID not found');
      return null;
    }

    try {
      const { data, error } = await supabase
        .from('time_off_records')
        .insert({
          ...record,
          company_id: userCompanyId,
        })
        .select()
        .single();

      if (error) throw error;
      
      // Add to local state
      setTimeOffRecords(prev => [data, ...prev]);
      return data;
    } catch (error: any) {
      console.error('Error creating time off record:', error);
      
      // Handle duplicate date error specifically
      if (error.code === '23505' && error.message?.includes('idx_time_off_records_unique_worker_date')) {
        Toast.show({
          type: 'error',
          text1: 'Time Off Already Exists',
          text2: 'A time off record for this date already exists for this worker.',
        });
      } else {
        Toast.show({
          type: 'error',
          text1: 'Failed to Create Time Off',
          text2: error.message || 'An unexpected error occurred.',
        });
      }
      return null;
    }
  }, [userCompanyId]);

  // Update an existing time off record
  const updateTimeOffRecord = React.useCallback(async (id: string, updates: Partial<TimeOffRecord>): Promise<boolean> => {
    try {
      const { error } = await supabase
        .from('time_off_records')
        .update(updates)
        .eq('id', id);

      if (error) throw error;

      // Update local state
      setTimeOffRecords(prev =>
        prev.map(record => (record.id === id ? { ...record, ...updates } : record))
      );
      return true;
    } catch (error: any) {
      console.error('Error updating time off record:', error);
      Alert.alert('Error', error.message || 'Failed to update time off record');
      return false;
    }
  }, []);

  // Delete a time off record
  const deleteTimeOffRecord = React.useCallback(async (id: string): Promise<boolean> => {
    try {
      const { error } = await supabase
        .from('time_off_records')
        .delete()
        .eq('id', id);

      if (error) {
        console.error('Delete error:', error);
        throw error;
      }

      // Remove from local state
      setTimeOffRecords(prev => prev.filter(record => record.id !== id));
      return true;
    } catch (error: any) {
      console.error('Error deleting time off record:', error);
      Alert.alert('Error', error.message || 'Failed to delete time off record');
      return false;
    }
  }, []);

  const createTimeOffGroup = React.useCallback(async (input: CreateTimeOffGroupInput): Promise<CreateTimeOffGroupResult> => {
    const { data, error } = await supabase.rpc('create_time_off_group', {
      p_worker_id: input.workerId,
      p_dates: input.dates,
      p_type: input.type,
      p_hours: input.hours,
      p_reason: input.reason ?? null,
      p_notes: input.notes ?? null,
    });
    if (error) throw error;
    return {
      groupId: data.group_id,
      created: data.created ?? [],
      skipped: data.skipped ?? [],
    };
  }, []);

  const updateTimeOffGroup = React.useCallback(async (groupId: string, updates: Partial<TimeOffRecord>, fromDate: string) => {
    const { error } = await supabase
      .from('time_off_records')
      .update(updates)
      .eq('group_id', groupId)
      .gte('date', fromDate);
    if (error) throw error;
    setTimeOffRecords(prev =>
      prev.map(r => (r.group_id === groupId && r.date >= fromDate ? { ...r, ...updates } : r))
    );
  }, []);

  const deleteTimeOffGroup = React.useCallback(async (groupId: string, fromDate: string) => {
    const { error } = await supabase
      .from('time_off_records')
      .delete()
      .eq('group_id', groupId)
      .gte('date', fromDate);
    if (error) throw error;
    setTimeOffRecords(prev => prev.filter(r => !(r.group_id === groupId && r.date >= fromDate)));
  }, []);

  return (
    <TimeOffContext.Provider
      value={{
        timeOffRecords,
        isLoading,
        createTimeOffRecord,
        updateTimeOffRecord,
        deleteTimeOffRecord,
        fetchTimeOffRecords,
        fetchTimeOffForWorker,
        createTimeOffGroup,
        updateTimeOffGroup,
        deleteTimeOffGroup,
      }}
    >
      {children}
    </TimeOffContext.Provider>
  );
};

export const useTimeOff = (): TimeOffContextType => {
  const context = useContext(TimeOffContext);
  if (!context) {
    throw new Error('useTimeOff must be used within a TimeOffProvider');
  }
  return context;
};
