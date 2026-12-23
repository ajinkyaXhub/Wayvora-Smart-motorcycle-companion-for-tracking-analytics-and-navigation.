import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import 'react-native-reanimated';
import '../services/rideTracking';


import { useColorScheme } from '@/components/useColorScheme';

export {
  // Catch any errors thrown by the Layout component.
  ErrorBoundary,
} from 'expo-router';

export const unstable_settings = {
  // Ensure that reloading on `/modal` keeps a back button present.
  anchor: '(tabs)',
};

// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, error] = useFonts({
    SpaceMono: require('../assets/fonts/SpaceMono-Regular.ttf'),
  });

  // Expo Router uses Error Boundaries to catch errors in the navigation tree.
  useEffect(() => {
    if (error) throw error;
  }, [error]);

  useEffect(() => {
    if (loaded) {
      SplashScreen.hideAsync();
    }
  }, [loaded]);

  if (!loaded) {
    return null;
  }

  return <RootLayoutNav />;
}

function RootLayoutNav() {
  const colorScheme = useColorScheme();

  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
     <Stack>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen
          name="ride/[id]"
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="fuel"
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="maintenance/index"
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="maintenance/[id]"
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="maintenance/repair/[id]"
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="documents/index"
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="analytics/index"
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="route-planner/index"
          options={{ headerShown: false }}
        />
        <Stack.Screen name="modal" options={{ presentation: 'modal' }} />
    </Stack>
    </ThemeProvider>
  );
}
