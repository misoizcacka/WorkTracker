import React, { useState } from 'react';
import { View, TextInput, TouchableOpacity, StyleSheet, Text, FlatList, Platform, Image } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { MediaType } from 'expo-image-picker';
import * as FileSystem from 'expo-file-system';
import { theme } from '../theme';

interface MessageInputProps {
  onSendMessage: (message: string, imageUris: string[]) => void;
  placeholder?: string;
}

const MessageInput: React.FC<MessageInputProps> = ({ onSendMessage, placeholder = 'Type a message...' }) => {
  const [newMessage, setNewMessage] = useState('');
  const [selectedImages, setSelectedImages] = useState<string[]>([]);

  const handlePickImage = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: 'images',
      quality: 1,
      allowsMultipleSelection: true,
      base64: true, // Request base64 directly from ImagePicker
    });

    if (!result.canceled) {
      const processedImages = await Promise.all(result.assets.map(async (asset) => {
        if (asset.type === 'image' && asset.uri) {
          if (asset.base64) {
            // ImagePicker returned base64 directly
            return `data:image/jpeg;base64,${asset.base64}`;
          } else if (Platform.OS === 'web' && asset.uri.startsWith('blob:')) {
            // Fallback for web if base64: true didn't yield base64 directly from blob
            const base64 = await FileSystem.readAsStringAsync(asset.uri, {
              encoding: 'base64',
            });
            // Determine image type dynamically if possible, or default to jpeg
            return `data:image/jpeg;base64,${base64}`;
          }
          return asset.uri; // Native file: URIs or http(s): URIs
        }
        return null;
      }));

      const validImages = processedImages.filter(uri => uri !== null) as string[];
      setSelectedImages(prev => [...prev, ...validImages]);
    }
  };

  const removeSelectedImage = (uri: string) => {
    setSelectedImages(prev => prev.filter(imageUri => imageUri !== uri));
  };

  const handleSend = () => {
    const trimmedMessage = newMessage.trim();
    if (trimmedMessage === '' && selectedImages.length === 0) return;

    onSendMessage(trimmedMessage, selectedImages);
    setNewMessage('');
    setSelectedImages([]);
  };

  const renderSelectedImagePreview = ({ item }: { item: string }) => {
    return (
      <View style={styles.previewImageContainer}>
        <Image source={{ uri: item }} style={styles.previewImage} />
        <TouchableOpacity onPress={() => removeSelectedImage(item)} style={styles.removeImageButton} accessibilityRole="button">
          <Ionicons name="close" size={14} color="white" />
        </TouchableOpacity>
      </View>
    );
  };

  return (
    <View style={styles.inputContainer}>
      {selectedImages.length > 0 && (
        <FlatList
          data={selectedImages}
          renderItem={renderSelectedImagePreview}
          keyExtractor={(item) => item}
          horizontal
          style={styles.previewList}
          showsHorizontalScrollIndicator={false}
        />
      )}
      <View style={styles.textInputRow}>
        <TextInput
          style={styles.input}
          value={newMessage}
          onChangeText={setNewMessage}
          placeholder={placeholder}
          placeholderTextColor={theme.colors.disabledText}
          multiline
          onSubmitEditing={handleSend}
        />
        <TouchableOpacity onPress={handlePickImage} style={styles.iconButton} accessibilityRole="button">
          <Ionicons name="image-outline" size={22} color={theme.colors.bodyText} />
        </TouchableOpacity>
        <TouchableOpacity onPress={handleSend} style={styles.sendButton} accessibilityRole="button">
          <Ionicons name="arrow-up" size={18} color="white" />
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  // Sits at the bottom of a card (radius.lg) with spacing(1.5) padding: 24 - 12 = 12.
  inputContainer: {
    padding: theme.spacing(1.5),
    borderTopWidth: 1,
    borderTopColor: theme.colors.divider,
  },
  textInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.pageBackground,
    borderWidth: 1,
    borderColor: theme.colors.cardBorder,
    borderRadius: theme.nestedRadius(theme.radius.lg, theme.spacing(1.5)),
    paddingLeft: theme.spacing(1),
    paddingRight: 6,
    minHeight: 48,
  },
  input: {
    flex: 1,
    maxHeight: 100,
    backgroundColor: 'transparent',
    paddingHorizontal: theme.spacing(1),
    color: theme.colors.headingText,
    fontSize: 16,
    paddingVertical: theme.spacing(1),
    ...Platform.select({ web: { outlineWidth: 0 } as any }),
  },
  iconButton: {
    padding: theme.spacing(1),
  },
  sendButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: theme.colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: theme.spacing(1),
  },
  previewList: {
    marginBottom: 8,
  },
  previewImageContainer: {
    position: 'relative',
    marginRight: 8,
    width: 60,
    height: 60,
    borderRadius: theme.radius.sm,
    overflow: 'hidden',
    backgroundColor: theme.colors.pageBackground,
  },
  previewImage: {
    width: '100%',
    height: '100%',
    resizeMode: 'cover',
  },
  removeImageButton: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderRadius: 10,
  },
});

export default MessageInput;