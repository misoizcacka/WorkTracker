import React, { createContext, useState, useCallback, useContext, useEffect } from 'react';
import { supabase } from '../utils/supabase';
import { decode } from 'base64-arraybuffer';
import { v4 as uuidv4 } from 'uuid';
import { Platform } from 'react-native';
import { compressImageAsync } from '../utils/imageCompression';
import AsyncStorage from '@react-native-async-storage/async-storage';

// Keep this for native platforms
import { readAsStringAsync } from 'expo-file-system/legacy';

const PROJECTS_CACHE_KEY = 'cached_projects';



// --- Helper function for platform-specific file reading ---
const readAsBase64 = async (uri: string): Promise<string> => {
  if (Platform.OS === 'web') {
    const response = await fetch(uri);
    const blob = await response.blob();
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        if (typeof reader.result === 'string') {
          resolve(reader.result.split(',')[1]); // Extract base64 part
        } else {
          reject(new Error("Failed to read blob as data URL."));
        }
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  } else {
    // Native platforms (iOS/Android)
    return readAsStringAsync(uri, { encoding: 'base64' });
  }
};

// --------- TYPE DEFINITIONS --------- //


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

export interface ProjectMessage {
  id: string;
  project_id: string;
  sender_id: string;
  type: 'text' | 'image';
  text: string | null;
  image_url: string | null;
  created_at: string;
  employees: {
    full_name: string;
    avatar_url: string | null;
  } | null;
}

export interface ProjectsContextType {
  projects: Project[];
  loadInitialProjects: () => Promise<void>;
  loadProjectsPage: (page: number, pageSize: number, searchQuery?: string) => Promise<{ data: Project[]; hasMore: boolean; error: any }>;
  createProject: (projectData: Omit<Project, 'id' | 'lastModified' | 'photos'> & { photos: string[] }) => Promise<Project | undefined>;
  updateProject: (projectId: string, projectData: Omit<Project, 'id' | 'lastModified' | 'photos'> & { photos: string[] }) => Promise<Project | undefined>;
  getProjectMessages: (projectId: string, limit: number, beforeTimestamp?: string) => Promise<{ messages: ProjectMessage[]; hasMore: boolean; }>;
  sendTextMessage: (projectId: string, text: string) => Promise<ProjectMessage | undefined>;
  sendImageMessage: (projectId: string, imageUri: string) => Promise<ProjectMessage | undefined>;
  isLoading: boolean;
  error: string | null;
}

export const ProjectsContext = createContext<ProjectsContextType | null>(null);

const PAGE_SIZE = 50;
type ProjectPayload = Omit<Project, 'id' | 'lastModified' | 'photos'> & { photos: string[] };

const mapProjectRecord = (projectRecord: any): Project => ({
  ...projectRecord,
  status: projectRecord.status === 'closed' ? 'closed' : 'active',
  photos: (projectRecord.project_photos || []).map((photo: { url: string }) => photo.url),
  lastModified: projectRecord.updated_at || projectRecord.created_at,
  location: { latitude: projectRecord.latitude, longitude: projectRecord.longitude },
  check_in_radius: projectRecord.check_in_radius ?? 150,
});

// --------- PROVIDER COMPONENT --------- //

export function ProjectsProvider({ children }: { children: React.ReactNode }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const uploadProjectPhotos = useCallback(async (projectId: string, photoUris: string[]) => {
    if (photoUris.length > 10) throw new Error('You can only upload a maximum of 10 photos.');

    const uploadedPhotoUrls: string[] = await Promise.all(
      photoUris.map(async (photoUri) => {
        if (/^https?:\/\//i.test(photoUri)) {
          return photoUri;
        }

        const compressedUri = await compressImageAsync(photoUri);
        const base64 = await readAsBase64(compressedUri);
        const filePath = `${projectId}/${Date.now()}-${uuidv4()}.jpeg`;
        const { data, error: uploadError } = await supabase.storage
          .from('project-images')
          .upload(filePath, decode(base64), { contentType: 'image/jpeg' });

        if (uploadError) {
          // Hide technical RLS errors from users
          console.error('Image upload error:', uploadError);
          throw new Error('Failed to upload image. Please try again.');
        }

        const { data: urlData } = supabase.storage.from('project-images').getPublicUrl(data.path);
        return urlData.publicUrl;
      })
    );

    return uploadedPhotoUrls;
  }, []);


  const loadInitialProjects = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const { data, error: fetchError } = await supabase
        .from('projects')
        .select(`*, project_photos ( url )`)
        .order('created_at', { ascending: false });

      if (fetchError) throw new Error(`Failed to fetch projects: ${fetchError.message}`);
      
      const mappedProjects: Project[] = data.map(mapProjectRecord);
      setProjects(mappedProjects);

      // Cache for offline use
      try {
        await AsyncStorage.setItem(PROJECTS_CACHE_KEY, JSON.stringify(mappedProjects));
      } catch (cacheErr) {
        console.warn('ProjectsContext: failed to cache projects:', cacheErr);
      }
    } catch (e: any) {
      setError(e.message);
      // Network error — try to serve from cache
      try {
        const cached = await AsyncStorage.getItem(PROJECTS_CACHE_KEY);
        if (cached) {
          setProjects(JSON.parse(cached));
        }
      } catch (cacheErr) {
        console.warn('ProjectsContext: failed to read project cache:', cacheErr);
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Load projects with pagination and search support
  const loadProjectsPage = useCallback(async (page: number, pageSize: number, searchQuery?: string) => {
    const from = page * pageSize;
    const to = from + pageSize - 1;

    try {
      let query = supabase
        .from('projects')
        .select(`*, project_photos ( url )`, { count: 'exact' })
        .order('created_at', { ascending: false });

      // Add search filter if provided
      if (searchQuery && searchQuery.trim().length > 0) {
        query = query.ilike('name', `%${searchQuery.trim()}%`);
      }

      const { data, error: fetchError, count } = await query.range(from, to);

      if (fetchError) throw new Error(`Failed to fetch projects: ${fetchError.message}`);

      const mappedProjects: Project[] = (data || []).map(mapProjectRecord);
      
      return {
        data: mappedProjects,
        hasMore: count ? count > to + 1 : false,
        error: null,
      };
    } catch (e: any) {
      console.error('ProjectsContext: loadProjectsPage error:', e);
      return {
        data: [],
        hasMore: false,
        error: e.message,
      };
    }
  }, []);

  // On mount: immediately seed from cache so assignments can resolve project
  // names/coordinates before the Supabase fetch completes (or if offline).
  useEffect(() => {
    AsyncStorage.getItem(PROJECTS_CACHE_KEY).then((cached) => {
      if (cached) {
        try {
          setProjects(JSON.parse(cached));
        } catch {}
      }
    });
  }, []);

  const createProject = async (
    projectData: ProjectPayload
  ): Promise<Project | undefined> => {
    setIsLoading(true);
    setError(null);
    const newProjectId = uuidv4();
    try {
      const uploadedPhotoUrls = await uploadProjectPhotos(newProjectId, projectData.photos);
      const { error: rpcError } = await supabase.rpc('create_project_with_photos', {
        project_id_in: newProjectId,
        name_in: projectData.name,
        address_in: projectData.address,
        explanation_in: projectData.explanation,
        status_in: projectData.status,
        color_in: projectData.color,
        latitude_in: projectData.location.latitude,
        longitude_in: projectData.location.longitude,
        photo_urls_in: uploadedPhotoUrls,
        check_in_radius_in: projectData.check_in_radius ?? 150,
      });
      if (rpcError) throw new Error(`Failed to create project: ${rpcError.message}`);
      // After creating, we should probably refetch to keep the list consistent
      loadInitialProjects();
      return { ...projectData, id: newProjectId, photos: uploadedPhotoUrls, lastModified: new Date().toISOString() };
    } catch (e: any) {
      setError(e.message);
      return undefined;
    } finally {
      setIsLoading(false);
    }
  };

  const updateProject = useCallback(async (
    projectId: string,
    projectData: ProjectPayload
  ): Promise<Project | undefined> => {
    setIsLoading(true);
    setError(null);

    try {
      const uploadedPhotoUrls = await uploadProjectPhotos(projectId, projectData.photos);

      const { error: updateError } = await supabase
        .from('projects')
        .update({
          name: projectData.name,
          address: projectData.address,
          explanation: projectData.explanation,
          status: projectData.status,
          color: projectData.color,
          latitude: projectData.location.latitude,
          longitude: projectData.location.longitude,
          check_in_radius: projectData.check_in_radius ?? 150,
        })
        .eq('id', projectId);

      if (updateError) throw new Error(`Failed to update project: ${updateError.message}`);

      const { error: deletePhotosError } = await supabase
        .from('project_photos')
        .delete()
        .eq('project_id', projectId);

      if (deletePhotosError) throw new Error(`Failed to update project photos: ${deletePhotosError.message}`);

      if (uploadedPhotoUrls.length > 0) {
        const { error: insertPhotosError } = await supabase
          .from('project_photos')
          .insert(uploadedPhotoUrls.map((url) => ({ project_id: projectId, url })));

        if (insertPhotosError) throw new Error(`Failed to save project photos: ${insertPhotosError.message}`);
      }

      await loadInitialProjects();

      return {
        ...projectData,
        id: projectId,
        photos: uploadedPhotoUrls,
        lastModified: new Date().toISOString(),
      };
    } catch (e: any) {
      setError(e.message);
      return undefined;
    } finally {
      setIsLoading(false);
    }
  }, [loadInitialProjects, uploadProjectPhotos]);

  const getProjectMessages = async (projectId: string, limit: number, beforeTimestamp?: string): Promise<{ messages: ProjectMessage[]; hasMore: boolean; }> => {
    if (!projectId) return { messages: [], hasMore: false };

    const { data, error } = await supabase.rpc('get_messages_for_project', {
      p_id: projectId,
      _limit: limit + 1, // Fetch one more to check if there are more pages
      _before_timestamp: beforeTimestamp
    });
    
    if (error) throw new Error(`Failed to fetch messages: ${error.message}`);
    
    const fetchedMessages = data || [];
    const hasMore = fetchedMessages.length > limit;
    const messages = hasMore ? fetchedMessages.slice(0, limit) : fetchedMessages;

    return { messages, hasMore };
  };

  const sendTextMessage = async (projectId: string, text: string): Promise<ProjectMessage | undefined> => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('You must be logged in to send a message.');
    const messageToInsert = { project_id: projectId, sender_id: user.id, type: 'text' as const, text: text };
    const { data, error } = await supabase.from('project_messages').insert(messageToInsert).select().single();
    if (error) throw new Error(`Failed to send message: ${error.message}`);
    return data;
  };

  const sendImageMessage = async (projectId: string, imageUri: string): Promise<ProjectMessage | undefined> => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('You must be logged in to send an image.');
    const messageId = uuidv4();
    const filePath = `${projectId}/${messageId}.jpeg`;
    const compressedUri = await compressImageAsync(imageUri);
    const base64 = await readAsBase64(compressedUri);
    const { error: uploadError } = await supabase.storage.from('project-message-images').upload(filePath, decode(base64), { contentType: 'image/jpeg' });
    if (uploadError) {
      console.error("Supabase storage upload error details:", uploadError);
      throw new Error(`Image upload failed: ${uploadError.message}`);
    }
    const { data: urlData } = supabase.storage.from('project-message-images').getPublicUrl(filePath);
    const messageToInsert = { id: messageId, project_id: projectId, sender_id: user.id, type: 'image' as const, image_url: urlData.publicUrl };
    const { data, error } = await supabase.from('project_messages').insert(messageToInsert).select().single();
    if (error) throw new Error(`Failed to save image message: ${error.message}`);
    return data;
  };

  useEffect(() => {
    loadInitialProjects();
  }, [loadInitialProjects]);

  return (
    <ProjectsContext.Provider value={{ projects, loadInitialProjects, loadProjectsPage, createProject, updateProject, getProjectMessages, sendTextMessage, sendImageMessage, isLoading, error }}>
      {children}
    </ProjectsContext.Provider>
  );
}

export function useProjects() {
  const context = useContext(ProjectsContext);
  if (!context) throw new Error('useProjects must be used within a ProjectsProvider');
  return context;
}
