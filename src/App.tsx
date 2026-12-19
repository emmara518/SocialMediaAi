import React from 'react';
import { AuthGate } from './components/AuthGate';
import { LusterProvider, useLuster } from './services/lusterStore';
import { BottomNav } from './components/layout/BottomNav';
import { FloatingAiButton } from './components/layout/FloatingAiButton';
import { NavigationDrawer } from './components/layout/NavigationDrawer';
import { DashboardScreen } from './screens/DashboardScreen';
import { ConversationsInboxScreen } from './screens/ConversationsInboxScreen';
import { ConversationDetailScreen } from './screens/ConversationDetailScreen';
import { OrdersListScreen } from './screens/OrdersListScreen';
import { OrderDetailScreen } from './screens/OrderDetailScreen';
import { ProductsScreen } from './screens/ProductsScreen';
import { ProductDetailScreen } from './screens/ProductDetailScreen';
import {
  PricingScreen,
  KnowledgeBaseScreen,
  CustomersScreen,
  ReportsScreen,
} from './screens/SecondaryScreens';
import { IntegrationsSettingsScreen } from './screens/IntegrationsSettingsScreen';
import { AiStrategistScreen } from './screens/AiStrategistScreen';
import { StrategistReportScreen } from './screens/StrategistReportScreen';
import { SocialHubScreen } from './screens/SocialHubScreen';

function MobileAppShell() {
  const { route } = useLuster();

  const renderScreen = () => {
    switch (route.screen) {
      case 'dashboard':
        return <DashboardScreen />;
      case 'conversations':
        return (
          <ConversationsInboxScreen initialFilter={route.initialFilter} />
        );
      case 'conversation_detail':
        return (
          <ConversationDetailScreen conversationId={route.conversationId} />
        );
      case 'orders':
        return <OrdersListScreen initialFilter={route.initialFilter} />;
      case 'order_detail':
        return <OrderDetailScreen orderId={route.orderId} />;
      case 'products':
        return <ProductsScreen />;
      case 'product_detail':
        return <ProductDetailScreen productId={route.productId} />;
      case 'pricing':
        return <PricingScreen />;
      case 'knowledge_base':
        return <KnowledgeBaseScreen />;
      case 'customers':
        return <CustomersScreen />;
      case 'reports':
        return <ReportsScreen />;
      case 'settings':
        return <IntegrationsSettingsScreen />;
      case 'ai_strategist':
        return <AiStrategistScreen />;
      case 'strategist_report':
        return <StrategistReportScreen />;
      case 'social_hub':
        return (
          <SocialHubScreen
            initialTab={route.initialTab}
            prefillPostText={route.prefillPostText}
          />
        );
      default:
        return <DashboardScreen />;
    }
  };

  return (
    <div className="min-h-dvh w-full bg-[#ECE9F7]">
      {/* Mobile-only viewport container: full width on phones, centered mobile viewport frame on larger screens with zero desktop layout */}
      <div className="w-full max-w-[430px] mx-auto min-h-dvh bg-[#F7F6FC] relative sm:border-x sm:border-[#DED8F2] sm:shadow-2xl overflow-x-hidden">
        {renderScreen()}
        <FloatingAiButton />
        <BottomNav />
        <NavigationDrawer />
      </div>
    </div>
  );
}

export default function App() {
  return (
    <AuthGate>
      <LusterProvider>
        <MobileAppShell />
      </LusterProvider>
    </AuthGate>
  );
}
