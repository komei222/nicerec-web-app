'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { getSavedLists, deleteList, SavedList, getConversionHistory, ConversionHistory } from '@/lib/list-storage-service';
import { Location } from '@/lib/types';

type Tab = 'saved' | 'history';

// Check if a location is too broad (country, continent, region, neighborhood, district, city)
// Must match the same function in results page for consistent counts
function isBroadLocation(location: Location): boolean {
  const category = location.category.toLowerCase();
  if (
    category === 'country' ||
    category === 'continent' ||
    category === 'region' ||
    category === 'neighborhood' ||
    category === 'district' ||
    category === 'city' ||
    category === 'area' ||
    category === 'town'
  ) {
    return true;
  }
  const broadPatterns = /^(france|germany|italy|switzerland|spain|portugal|japan|china|usa|uk|england|europe|asia|africa|america|tokyo|kyoto|osaka|yokohama|ginza|shibuya|shinjuku|asakusa|harajuku|akihabara|roppongi|ueno)$/i;
  return broadPatterns.test(location.name.trim());
}

// Get the filtered location count (excluding broad locations)
function getFilteredLocationCount(locations: Location[]): number {
  return locations.filter(loc => !isBroadLocation(loc)).length;
}

export default function SavedListsPage() {
  const router = useRouter();
  const { user, loading: authLoading, signOut } = useAuth();
  const [lists, setLists] = useState<SavedList[]>([]);
  const [history, setHistory] = useState<ConversionHistory[]>([]);
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<Tab>('saved');

  useEffect(() => {
    if (authLoading) return;

    if (!user) {
      router.push('/login');
      return;
    }

    loadData();
  }, [user, authLoading, router]);

  const loadData = async () => {
    if (!user) return;

    try {
      const [savedLists, conversionHistory] = await Promise.all([
        getSavedLists(user.uid),
        getConversionHistory(user.uid)
      ]);
      setLists(savedLists);
      setHistory(conversionHistory);
    } catch (error) {
      console.error('Error loading data:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (listId: string) => {
    if (!confirm('Are you sure you want to delete this list?')) return;

    setDeleting(listId);
    try {
      await deleteList(listId);
      setLists(lists.filter(l => l.id !== listId));
    } catch (error) {
      console.error('Error deleting list:', error);
      alert('Failed to delete list');
    } finally {
      setDeleting(null);
    }
  };

  const handleViewList = (list: SavedList) => {
    sessionStorage.setItem('nicerec-results', JSON.stringify({
      locations: list.locations,
      videoTitle: list.videoTitle,
      youtubeUrl: list.youtubeUrl,
      primaryLocation: list.primaryLocation,
    }));
    sessionStorage.setItem('nicerec-credit-used', 'true'); // Don't deduct credit for viewing saved
    router.push('/results');
  };

  const handleSignOut = async () => {
    await signOut();
    router.push('/');
  };

  if (authLoading || loading) {
    return (
      <main className="min-h-screen flex items-center justify-center">
        <div className="w-[26px] h-[26px] border-[3px] border-[#1A1A1A] border-t-transparent rounded-full animate-spin" />
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-white">
      {/* Header */}
      <header className="sticky top-0 bg-white/80 backdrop-blur-md border-b border-[#E8E8E8] z-10">
        <div className="max-w-[680px] mx-auto px-[26px] py-[16px]">
          <div className="flex items-center justify-between gap-[16px]">
            <div className="flex items-center gap-[16px]">
              <button
                onClick={() => router.push('/')}
                className="w-[42px] h-[42px] rounded-xl bg-[#FAF9F6] border border-[#E8E8E8] flex items-center justify-center hover:border-[#D1D5DB] transition-colors"
              >
                <span className="text-[21px]">🗺️</span>
              </button>
              <div>
                <h1 className="text-[16px] font-semibold text-[#1A1A1A]">My Saved Lists</h1>
                <p className="text-[13px] text-[#6B7280]">{user?.email || user?.phoneNumber}</p>
              </div>
            </div>
            <div className="flex items-center gap-[10px]">
              <button
                onClick={() => router.push('/')}
                className="
                  px-[14px] py-[10px]
                  text-[13px] font-medium
                  bg-[#1A1A1A] text-white
                  rounded-lg
                  hover:bg-[#2D2D2D]
                  transition-all duration-150
                  flex items-center gap-[6px]
                "
              >
                <svg className="w-[14px] h-[14px]" viewBox="0 0 20 20" fill="currentColor">
                  <path fillRule="evenodd" d="M10 3a1 1 0 011 1v5h5a1 1 0 110 2h-5v5a1 1 0 11-2 0v-5H4a1 1 0 110-2h5V4a1 1 0 011-1z" clipRule="evenodd" />
                </svg>
                Add More
              </button>
              <button
                onClick={handleSignOut}
                className="
                  px-[14px] py-[10px]
                  text-[13px] font-medium
                  text-[#6B7280]
                  rounded-lg
                  border border-[#E8E8E8]
                  hover:border-[#D1D5DB] hover:text-[#1A1A1A]
                  transition-all duration-150
                "
              >
                Sign Out
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Tabs */}
      <div className="max-w-[680px] mx-auto px-[26px] pt-[16px]">
        <div className="flex gap-[4px] p-[4px] bg-[#FAF9F6] rounded-xl">
          <button
            onClick={() => setActiveTab('saved')}
            className={`
              flex-1 py-[10px] px-[16px]
              text-[14px] font-medium
              rounded-lg
              transition-all duration-150
              ${activeTab === 'saved'
                ? 'bg-white text-[#1A1A1A] shadow-sm'
                : 'text-[#6B7280] hover:text-[#1A1A1A]'
              }
            `}
          >
            Saved Lists ({lists.length})
          </button>
          <button
            onClick={() => setActiveTab('history')}
            className={`
              flex-1 py-[10px] px-[16px]
              text-[14px] font-medium
              rounded-lg
              transition-all duration-150
              ${activeTab === 'history'
                ? 'bg-white text-[#1A1A1A] shadow-sm'
                : 'text-[#6B7280] hover:text-[#1A1A1A]'
              }
            `}
          >
            History ({history.length})
          </button>
        </div>
      </div>

      {/* Content */}
      <div className="max-w-[680px] mx-auto px-[26px] py-[26px]">
        {activeTab === 'saved' ? (
          // Saved Lists Tab
          lists.length === 0 ? (
            <div className="text-center py-[68px]">
              <div className="w-[68px] h-[68px] mx-auto mb-[26px] rounded-2xl bg-[#FAF9F6] border border-[#E8E8E8] flex items-center justify-center">
                <span className="text-[34px]">📋</span>
              </div>
              <h2 className="text-[21px] font-semibold text-[#1A1A1A] mb-[10px]">
                No saved lists yet
              </h2>
              <p className="text-[14px] text-[#6B7280] mb-[26px]">
                Extract locations from a video and save the list to see it here.
              </p>
              <button
                onClick={() => router.push('/')}
                className="
                  px-[26px] py-[14px]
                  bg-[#1A1A1A] text-white
                  text-[14px] font-medium
                  rounded-xl
                  hover:bg-[#2D2D2D]
                  transition-colors
                "
              >
                Add More
              </button>
            </div>
          ) : (
            <div className="space-y-[16px]">
              {lists.map((list) => (
                <div
                  key={list.id}
                  className="
                    bg-[#FAF9F6] rounded-xl p-[16px]
                    border border-transparent
                    hover:border-[#E8E8E8]
                    transition-all duration-150
                  "
                >
                  <div className="flex items-start gap-[16px]">
                    <div
                      onClick={() => handleViewList(list)}
                      className="flex-1 cursor-pointer"
                    >
                      <h3 className="text-[16px] font-medium text-[#1A1A1A] leading-tight mb-[6px]">
                        {list.videoTitle}
                      </h3>
                      {list.primaryLocation && (
                        <p className="text-[13px] text-[#6B7280] mb-[10px]">
                          {list.primaryLocation}
                        </p>
                      )}
                      <div className="flex items-center gap-[10px]">
                        <span className="text-[12px] text-[#8B7355] bg-[#F5F2E8] px-[10px] py-[4px] rounded-full">
                          {getFilteredLocationCount(list.locations)} locations
                        </span>
                        <span className="text-[12px] text-[#9CA3AF]">
                          {new Date(list.createdAt).toLocaleDateString()}
                        </span>
                      </div>
                    </div>
                    <button
                      onClick={() => handleDelete(list.id)}
                      disabled={deleting === list.id}
                      className="
                        w-[36px] h-[36px]
                        rounded-lg
                        flex items-center justify-center
                        text-[#9CA3AF]
                        hover:text-[#DC2626] hover:bg-[#FEF2F2]
                        transition-all duration-150
                        disabled:opacity-50
                      "
                    >
                      {deleting === list.id ? (
                        <div className="w-[14px] h-[14px] border-2 border-[#9CA3AF] border-t-transparent rounded-full animate-spin" />
                      ) : (
                        <svg className="w-[18px] h-[18px]" viewBox="0 0 20 20" fill="currentColor">
                          <path fillRule="evenodd" d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm5-1a1 1 0 00-1 1v6a1 1 0 102 0V8a1 1 0 00-1-1z" clipRule="evenodd" />
                        </svg>
                      )}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : (
          // History Tab
          history.length === 0 ? (
            <div className="text-center py-[68px]">
              <div className="w-[68px] h-[68px] mx-auto mb-[26px] rounded-2xl bg-[#FAF9F6] border border-[#E8E8E8] flex items-center justify-center">
                <span className="text-[34px]">📜</span>
              </div>
              <h2 className="text-[21px] font-semibold text-[#1A1A1A] mb-[10px]">
                No history yet
              </h2>
              <p className="text-[14px] text-[#6B7280] mb-[26px]">
                Your extraction history will appear here.
              </p>
              <button
                onClick={() => router.push('/')}
                className="
                  px-[26px] py-[14px]
                  bg-[#1A1A1A] text-white
                  text-[14px] font-medium
                  rounded-xl
                  hover:bg-[#2D2D2D]
                  transition-colors
                "
              >
                Add More
              </button>
            </div>
          ) : (
            <div className="space-y-[16px]">
              {history.map((item) => (
                <a
                  key={item.id}
                  href={item.youtubeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="
                    block bg-[#FAF9F6] rounded-xl p-[16px]
                    border border-transparent
                    hover:border-[#E8E8E8]
                    transition-all duration-150
                  "
                >
                  <h3 className="text-[16px] font-medium text-[#1A1A1A] leading-tight mb-[6px]">
                    {item.videoTitle}
                  </h3>
                  {item.primaryLocation && (
                    <p className="text-[13px] text-[#6B7280] mb-[10px]">
                      {item.primaryLocation}
                    </p>
                  )}
                  <div className="flex items-center gap-[10px]">
                    <span className="text-[12px] text-[#8B7355] bg-[#F5F2E8] px-[10px] py-[4px] rounded-full">
                      {item.locationCount} locations
                    </span>
                    <span className="text-[12px] text-[#9CA3AF]">
                      {new Date(item.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                </a>
              ))}
            </div>
          )
        )}
      </div>
    </main>
  );
}
