import React, { useState, useEffect } from 'react';
import { StyleSheet, Text, View, ScrollView, TouchableOpacity, ActivityIndicator, RefreshControl } from 'react-native';
import * as Location from 'expo-location';
import { Bus, MapPin, RefreshCw, Clock, Navigation, ChevronDown, ChevronUp } from 'lucide-react-native';

// ==========================================
// Type Definitions
// ==========================================
interface TransitStop {
  // FIX: Change stopId to string to safely accommodate 16-character KMB hashes
  stopId: string; 
  companyCode: string;
  routeNameE: string;
  stopNameC: string;
  stopNameE: string;
  lat: number;
  lng: number;
  stopPickDrop: number;
  routeSeq: number;
  stopSeq: number;
}

interface EtaRecord {
  route: string;
  eta: string;
  dest_tc: string;
  dest_en: string;
  rmk_en: string;
}

// ==========================================
// Helper Utility Functions
// ==========================================
const calculateMinutesLeft = (isoString: string): number | null => {
  if (!isoString) return null;
  const diffMs = new Date(isoString).getTime() - new Date().getTime();
  const minutes = Math.floor(diffMs / 1000 / 60);
  return minutes < 0 ? 0 : minutes;
};

// ==========================================
// Reusable Sub-Components
// ==========================================

const Header = ({ onRefresh }: { onRefresh: () => void }) => (
  <View style={styles.header}>
    <View>
      <Text style={styles.headerTitle}>NextPenguin 🐧</Text>
      <Text style={styles.headerSubtitle}>HK Edge Infrastructure Connected</Text>
    </View>
    <TouchableOpacity onPress={onRefresh} style={styles.refreshButton} activeOpacity={0.7}>
      <RefreshCw size={18} color="#d97706" />
    </TouchableOpacity>
  </View>
);

const LoadingState = () => (
  <View style={styles.centerContainer}>
    <ActivityIndicator size="large" color="#d97706" />
    <Text style={styles.loadingText}>Scanning spatial coordinate indexes...</Text>
  </View>
);

const EmptyState = () => (
  <View style={styles.emptyContainer}>
    <MapPin size={32} color="#94a3b8" />
    <Text style={styles.emptyText}>No active routes found matching this position radius.</Text>
  </View>
);

const EtaRow = ({ eta, isLast }: { eta: EtaRecord; isLast: boolean }) => {
  const mins = calculateMinutesLeft(eta.eta);

  return (
    <View style={[styles.etaRow, isLast && styles.etaRowLast]}>
      <View style={styles.etaDestination}>
        <Text style={styles.destTc}>To {eta.dest_tc}</Text>
        <Text style={styles.destEn} numberOfLines={1}>
          {eta.dest_en} {eta.rmk_en ? `(${eta.rmk_en})` : ''}
        </Text>
      </View>
      
      <View style={styles.etaTimeContainer}>
        {mins === 0 ? (
          <Text style={styles.arrivingText}>Arriving</Text>
        ) : mins !== null ? (
          <>
            <Text style={styles.minsText}>{mins}</Text>
            <Text style={styles.minsUnit}>min</Text>
          </>
        ) : (
          <Text style={styles.noTimeText}>--</Text>
        )}
      </View>
    </View>
  );
};

const StopCard = ({ stop }: { stop: TransitStop }) => {
  const [etas, setEtas] = useState<EtaRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [isExpanded, setIsExpanded] = useState<boolean>(false);

  useEffect(() => {
    const fetchEtasForStop = async () => {
      try {
        let url = '';
        const normalizedRoute = stop.routeNameE.trim().toUpperCase();

        if (stop.companyCode === 'KMB' || stop.companyCode === 'LWB') {
          url = `https://data.etabus.gov.hk/v1/transport/kmb/stop-eta/${stop.stopId}`;
        } else if (stop.companyCode === 'CTB' || stop.companyCode === 'NWFB') {
          const formattedStopId = String(stop.stopId).padStart(6, '0');
          url = `https://rt.data.gov.hk/v2/transport/citybus/eta/CTB/${formattedStopId}/${normalizedRoute}`;
        } else if (stop.companyCode === 'GMB') {
          // GMB API endpoint
          url = `https://data.etagmb.gov.hk/eta/stop/${stop.stopId}`;
        }

        if (!url) return;

        const res = await fetch(url);
        const json = await res.json();
        
        let cleanEtas: EtaRecord[] = [];

        if (stop.companyCode === 'GMB') {
          // GMB Structure: data is an array of routes, each containing an 'eta' array
          const routeData = json.data?.find((r: any) => 
            // Note: You may need to verify if your backend 'routeNameE' matches 
            // the internal GMB route identifier, or add a route mapping field.
            String(r.route_id) === normalizedRoute 
          );

          if (routeData && routeData.eta) {
            cleanEtas = routeData.eta.map((item: any) => ({
              route: normalizedRoute,
              eta: item.timestamp,
              dest_tc: 'GMB', // GMB API does not provide destination name in this endpoint
              dest_en: 'Minibus',
              rmk_en: item.remarks_en || '',
            }));
          }
        } else {
          // Existing KMB/CTB logic
          var rawRecords = json.data || [];
          cleanEtas = rawRecords
            .filter((item: any) => item.route && item.route.trim().toUpperCase() === normalizedRoute)
            .map((item: any) => ({
              route: item.route,
              eta: item.eta || '',
              dest_tc: item.dest_tc || item.dest || '未知目的地',
              dest_en: item.dest_en || item.dest || 'Unknown Destination',
              rmk_en: item.rmk_en || '',
            }));
        }

        setEtas(cleanEtas);
      } catch (err) {
        console.error(`Failed to load ETA for stop ${stop.stopId}:`, err);
      } finally {
        setLoading(false);
      }
    };

    fetchEtasForStop();
  }, [stop]);

  const isKmb = stop.companyCode === 'KMB' || stop.companyCode === 'LWB';
  const immediateEta = etas[0];
  const immediateMins = immediateEta ? calculateMinutesLeft(immediateEta.eta) : null;

  return (
    <View style={styles.card}>
      <TouchableOpacity
        onPress={() => setIsExpanded(!isExpanded)}
        activeOpacity={0.7}
        style={styles.cardHeader}
      >
        <View style={styles.cardLeft}>
          <View style={[styles.badge, isKmb ? styles.badgeKmb : styles.badgeCtb]}>
            <Text style={[styles.badgeText, !isKmb && styles.badgeTextCtb]}>{stop.routeNameE}</Text>
          </View>
          
          <View style={styles.stopDetails}>
            <Text style={styles.stopNameC} numberOfLines={1}>
              {stop.stopNameC}
            </Text>
            <Text style={styles.stopNameE} numberOfLines={1}>
              {stop.stopNameE}
            </Text>
          </View>
        </View>

        <View style={styles.cardRight}>
          {loading ? (
            <ActivityIndicator size="small" color="#d97706" />
          ) : immediateMins !== null ? (
            <View style={styles.immediateEtaContainer}>
              <Text style={immediateMins === 0 ? styles.arrivingTextInline : styles.minsTextInline}>
                {immediateMins === 0 ? 'Arriving' : `${immediateMins}m`}
              </Text>
              {isExpanded ? <ChevronUp size={14} color="#64748b" /> : <ChevronDown size={14} color="#64748b" />}
            </View>
          ) : (
            <Text style={styles.noScheduleText}>No Bus</Text>
          )}
          <Text style={styles.companyBadge}>{stop.companyCode}</Text>
        </View>
      </TouchableOpacity>

      {/* Expanded view showing subsequent/detailed records */}
      {isExpanded && (
        <View style={styles.drawer}>
          {etas.length === 0 ? (
            <Text style={styles.drawerEmptyText}>No upcoming schedules returned from operator.</Text>
          ) : (
            etas.map((eta, idx) => (
              <EtaRow key={idx} eta={eta} isLast={idx === etas.length - 1} />
            ))
          )}
        </View>
      )}
    </View>
  );
};

// ==========================================
// Main Application Component
// ==========================================
export default function App() {
  const [location, setLocation] = useState<Location.LocationObject | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [stops, setStops] = useState<TransitStop[]>([]);

  const getUserLocation = async () => {
    try {
      let { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        alert('Permission to access location was denied. Showing fallback Central District coordinates.');
        return { coords: { latitude: 22.28552, longitude: 114.15769 } };
      }
      return await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    } catch (e) {
      return { coords: { latitude: 22.28552, longitude: 114.15769 } };
    }
  };

  const fetchNearbyStops = async (lat: number, lng: number) => {
    try {
      const response = await fetch(
        `https://nextpenguin-backend.penguincre8te.workers.dev/search?lat=${lat}&lng=${lng}&radius=0.5`
      );
      const json = await response.json();
      if (json.success) {
        setStops(json.data || []);
      }
    } catch (error) {
      console.error('Backend lookup execution failed:', error);
    }
  };

  const initDataPipeline = async () => {
    setLoading(true);
    const loc = await getUserLocation();
    if (loc) {
      setLocation(loc as Location.LocationObject);
      await fetchNearbyStops(loc.coords.latitude, loc.coords.longitude);
    }
    setLoading(false);
  };

  const handlePullToRefresh = async () => {
    setRefreshing(true);
    if (location) {
      await fetchNearbyStops(location.coords.latitude, location.coords.longitude);
    }
    setRefreshing(false);
  };

  useEffect(() => {
    initDataPipeline();
  }, []);

  return (
    <View style={styles.container}>
      <Header onRefresh={initDataPipeline} />

      {loading ? (
        <LoadingState />
      ) : (
        <ScrollView 
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={handlePullToRefresh} tintColor="#d97706" />
          }
        >
          <View style={styles.sectionHeader}>
            <Navigation size={14} color="#64748b" style={styles.navigationIcon} />
            <Text style={styles.sectionHeaderText}>Stops Within ~500m Bounding Box</Text>
          </View>

          {stops.length === 0 ? (
            <EmptyState />
          ) : (
            stops.map((stop, index) => (
              <StopCard key={`${stop.stopId}-${stop.routeNameE}-${index}`} stop={stop} />
            ))
          )}
        </ScrollView>
      )}
    </View>
  );
}

// ==========================================
// Stylesheet Config (Clean Light UI)
// ==========================================
const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8fafc', // Light slate background
    paddingTop: 56, 
    paddingHorizontal: 16, 
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between', 
    alignItems: 'center',
    marginBottom: 20, 
    backgroundColor: '#ffffff', 
    padding: 16,
    borderRadius: 16, 
    borderWidth: 1,
    borderColor: '#e2e8f0', 
  },
  headerTitle: {
    fontSize: 22, 
    fontWeight: '900', 
    color: '#0f172a', 
    letterSpacing: -0.5, 
  },
  headerSubtitle: {
    fontSize: 12, 
    color: '#64748b', 
    fontWeight: '500', 
    marginTop: 4, 
  },
  refreshButton: {
    padding: 10, 
    backgroundColor: '#f1f5f9', 
    borderRadius: 12, 
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingTop: 60,
  },
  loadingText: {
    color: '#64748b', 
    fontSize: 14, 
    marginTop: 12, 
    fontWeight: '600', 
    letterSpacing: 0.5, 
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12, 
    paddingHorizontal: 4, 
  },
  navigationIcon: {
    marginRight: 6, 
  },
  sectionHeaderText: {
    fontSize: 11, 
    color: '#64748b', 
    fontWeight: '700', 
    textTransform: 'uppercase',
    letterSpacing: 1.2, 
  },
  emptyContainer: {
    padding: 32, 
    backgroundColor: '#ffffff', 
    borderWidth: 1,
    borderColor: '#e2e8f0', 
    borderRadius: 16, 
    alignItems: 'center',
  },
  emptyText: {
    color: '#64748b', 
    textAlign: 'center',
    marginTop: 12, 
    fontWeight: '500', 
  },
  card: {
    marginBottom: 12, 
    backgroundColor: '#ffffff', 
    borderWidth: 1,
    borderColor: '#e2e8f0', 
    borderRadius: 16, 
    overflow: 'hidden',
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 2,
  },
  cardHeader: {
    padding: 16,
    flexDirection: 'row',
    justifyContent: 'space-between', 
    alignItems: 'center',
  },
  cardLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    paddingRight: 8, 
  },
  badge: {
    width: 58, 
    height: 38, 
    borderRadius: 10, 
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12, 
    borderWidth: 1,
  },
  badgeKmb: {
    backgroundColor: '#dc2626', 
    borderColor: '#b91c1c', 
  },
  badgeCtb: {
    backgroundColor: '#facc15', 
    borderColor: '#eab308', 
  },
  badgeText: {
    fontSize: 15, 
    fontWeight: '900', 
    color: '#ffffff', 
  },
  badgeTextCtb: {
    color: '#0f172a',
  },
  stopDetails: {
    flex: 1,
  },
  stopNameC: {
    color: '#0f172a', 
    fontWeight: '700', 
    fontSize: 16, 
    lineHeight: 22, 
  },
  stopNameE: {
    color: '#64748b', 
    fontSize: 12, 
    fontWeight: '500', 
    marginTop: 2, 
  },
  cardRight: {
    alignItems: 'flex-end', 
    minWidth: 75,
  },
  companyBadge: {
    fontSize: 9, 
    fontWeight: '700', 
    color: '#475569', 
    letterSpacing: 0.5, 
    backgroundColor: '#f1f5f9', 
    paddingHorizontal: 6, 
    paddingVertical: 2, 
    borderRadius: 6, 
    marginTop: 4,
  },
  immediateEtaContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  minsTextInline: {
    fontSize: 16,
    fontWeight: '800',
    color: '#d97706',
  },
  arrivingTextInline: {
    fontSize: 14,
    fontWeight: '900',
    color: '#059669',
  },
  noScheduleText: {
    fontSize: 12,
    color: '#94a3b8',
    fontWeight: '600',
  },
  drawer: {
    backgroundColor: '#f8fafc', 
    borderTopWidth: 1,
    borderColor: '#e2e8f0', 
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  drawerEmptyText: {
    color: '#94a3b8', 
    fontSize: 12, 
    textAlign: 'center',
    paddingVertical: 12, 
  },
  etaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between', 
    alignItems: 'center',
    paddingVertical: 12, 
    borderBottomWidth: 1,
    borderColor: '#e2e8f0', 
  },
  etaRowLast: {
    borderBottomWidth: 0,
  },
  etaDestination: {
    flex: 1,
    paddingRight: 8, 
  },
  destTc: {
    color: '#334155', 
    fontWeight: '700', 
    fontSize: 13, 
  },
  destEn: {
    color: '#64748b', 
    fontSize: 11, 
    marginTop: 1, 
  },
  etaTimeContainer: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  arrivingText: {
    color: '#059669', 
    fontWeight: '900', 
    fontSize: 16, 
  },
  minsText: {
    color: '#d97706', 
    fontWeight: '900', 
    fontSize: 18, 
  },
  minsUnit: {
    color: '#64748b', 
    fontWeight: '700', 
    fontSize: 11, 
    marginLeft: 2, 
  },
  noTimeText: {
    color: '#94a3b8',
    fontSize: 16,
  },
});