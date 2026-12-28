import {
  Apple, Armchair, Baby, Backpack, Beef, Bike, Blocks, Briefcase, Bus, CakeSlice, Camera, Car, CarTaxiFront, Carrot, Cigarette, CircleEllipsis, Clapperboard, Coffee, CookingPot, CupSoda, Droplets, Dumbbell, Egg, Flame, Flower2, Footprints, Fuel, Gamepad2, Gem, Gift, Glasses, GraduationCap, HeartHandshake, HeartPulse, Home, Landmark, Laptop, Leaf, Microscope, Milk, Music, Package, PaintRoller, PartyPopper, PawPrint, Pill, Plane, PlugZap, Printer, ReceiptText, Refrigerator, Scissors, ShieldCheck, Shirt, ShoppingBag, ShoppingBasket, Siren, Smartphone, Sparkles, Sprout, Stethoscope, Store, TrainFront, Trash2, Trophy, Users, Utensils, WashingMachine, Watch, Waves, Wifi, Wine, Wrench, Zap,
  type LucideIcon,
} from 'lucide-react';

export const CATEGORY_ICONS: Record<string, LucideIcon> = {
  Apple, Armchair, Baby, Backpack, Beef, Bike, Blocks, Briefcase, Bus, CakeSlice, Camera, Car, CarTaxiFront, Carrot, Cigarette, CircleEllipsis, Clapperboard, Coffee, CookingPot, CupSoda, Droplets, Dumbbell, Egg, Flame, Flower2, Footprints, Fuel, Gamepad2, Gem, Gift, Glasses, GraduationCap, HeartHandshake, HeartPulse, Home, Landmark, Laptop, Leaf, Microscope, Milk, Music, Package, PaintRoller, PartyPopper, PawPrint, Pill, Plane, PlugZap, Printer, ReceiptText, Refrigerator, Scissors, ShieldCheck, Shirt, ShoppingBag, ShoppingBasket, Siren, Smartphone, Sparkles, Sprout, Stethoscope, Store, TrainFront, Trash2, Trophy, Users, Utensils, WashingMachine, Watch, Waves, Wifi, Wine, Wrench, Zap,
};

export interface CategorySub { name: string; icon: string; color: string; custom?: boolean }
export interface CategoryMain { name: string; icon: string; color: string; subs: CategorySub[]; custom?: boolean }
export interface CategorySelection { main: string; sub: string; value: string; icon: string; color: string; custom?: boolean }

export const CATEGORY_TAXONOMY: CategoryMain[] = [
  {
    "name": "Home & Housing",
    "icon": "Home",
    "color": "#059669",
    "subs": [
      {
        "name": "Rent",
        "icon": "Home",
        "color": "#059669"
      },
      {
        "name": "PG",
        "icon": "Home",
        "color": "#059669"
      },
      {
        "name": "Hostel",
        "icon": "Home",
        "color": "#059669"
      },
      {
        "name": "Society Maintenance",
        "icon": "Sparkles",
        "color": "#059669"
      },
      {
        "name": "Property Tax",
        "icon": "ReceiptText",
        "color": "#059669"
      },
      {
        "name": "Home Loan EMI",
        "icon": "Home",
        "color": "#059669"
      },
      {
        "name": "House Deposit",
        "icon": "Home",
        "color": "#059669"
      },
      {
        "name": "Brokerage",
        "icon": "Home",
        "color": "#059669"
      },
      {
        "name": "Shifting/Movers",
        "icon": "Home",
        "color": "#059669"
      },
      {
        "name": "Furniture",
        "icon": "Armchair",
        "color": "#059669"
      },
      {
        "name": "Appliances",
        "icon": "Refrigerator",
        "color": "#059669"
      },
      {
        "name": "Home Decor",
        "icon": "Armchair",
        "color": "#059669"
      },
      {
        "name": "Kitchen Setup",
        "icon": "CookingPot",
        "color": "#059669"
      },
      {
        "name": "Cleaning Supplies",
        "icon": "Sparkles",
        "color": "#059669"
      },
      {
        "name": "Maid",
        "icon": "Sparkles",
        "color": "#059669"
      },
      {
        "name": "Cook",
        "icon": "Sparkles",
        "color": "#059669"
      },
      {
        "name": "Security",
        "icon": "Sparkles",
        "color": "#059669"
      },
      {
        "name": "Gardener",
        "icon": "Sparkles",
        "color": "#059669"
      },
      {
        "name": "Pest Control",
        "icon": "Sparkles",
        "color": "#059669"
      },
      {
        "name": "Painting",
        "icon": "PaintRoller",
        "color": "#059669"
      },
      {
        "name": "Plumbing",
        "icon": "Droplets",
        "color": "#059669"
      },
      {
        "name": "Electrician",
        "icon": "Zap",
        "color": "#059669"
      },
      {
        "name": "Carpenter",
        "icon": "Wrench",
        "color": "#059669"
      },
      {
        "name": "Mason",
        "icon": "Wrench",
        "color": "#059669"
      },
      {
        "name": "Home Repair",
        "icon": "Wrench",
        "color": "#059669"
      },
      {
        "name": "Renovation",
        "icon": "Wrench",
        "color": "#059669"
      }
    ]
  },
  {
    "name": "Utilities & Bills",
    "icon": "Zap",
    "color": "#f59e0b",
    "subs": [
      {
        "name": "Electricity",
        "icon": "Zap",
        "color": "#f59e0b"
      },
      {
        "name": "Water",
        "icon": "Droplets",
        "color": "#f59e0b"
      },
      {
        "name": "LPG Cylinder",
        "icon": "Home",
        "color": "#f59e0b"
      },
      {
        "name": "Piped Gas",
        "icon": "Flame",
        "color": "#f59e0b"
      },
      {
        "name": "Internet Wi-Fi",
        "icon": "Wifi",
        "color": "#f59e0b"
      },
      {
        "name": "Mobile Recharge",
        "icon": "Smartphone",
        "color": "#f59e0b"
      },
      {
        "name": "Mobile Postpaid",
        "icon": "Smartphone",
        "color": "#f59e0b"
      },
      {
        "name": "DTH",
        "icon": "Smartphone",
        "color": "#f59e0b"
      },
      {
        "name": "Cable TV",
        "icon": "Refrigerator",
        "color": "#f59e0b"
      },
      {
        "name": "Landline",
        "icon": "Smartphone",
        "color": "#f59e0b"
      },
      {
        "name": "Garbage/Waste",
        "icon": "Trash2",
        "color": "#f59e0b"
      },
      {
        "name": "Inverter Battery",
        "icon": "Zap",
        "color": "#f59e0b"
      },
      {
        "name": "Generator Fuel",
        "icon": "Zap",
        "color": "#f59e0b"
      },
      {
        "name": "Solar Maintenance",
        "icon": "Sparkles",
        "color": "#f59e0b"
      }
    ]
  },
  {
    "name": "Food & Groceries",
    "icon": "ShoppingBasket",
    "color": "#f97316",
    "subs": [
      {
        "name": "Groceries",
        "icon": "ShoppingBasket",
        "color": "#f97316"
      },
      {
        "name": "Vegetables",
        "icon": "Carrot",
        "color": "#f97316"
      },
      {
        "name": "Fruits",
        "icon": "Apple",
        "color": "#f97316"
      },
      {
        "name": "Milk",
        "icon": "Milk",
        "color": "#f97316"
      },
      {
        "name": "Curd/Paneer",
        "icon": "Milk",
        "color": "#f97316"
      },
      {
        "name": "Eggs",
        "icon": "Egg",
        "color": "#f97316"
      },
      {
        "name": "Meat",
        "icon": "Beef",
        "color": "#f97316"
      },
      {
        "name": "Fish",
        "icon": "Beef",
        "color": "#f97316"
      },
      {
        "name": "Rice",
        "icon": "ShoppingBasket",
        "color": "#f97316"
      },
      {
        "name": "Atta",
        "icon": "ShoppingBasket",
        "color": "#f97316"
      },
      {
        "name": "Dal/Pulses",
        "icon": "ShoppingBasket",
        "color": "#f97316"
      },
      {
        "name": "Oil/Ghee",
        "icon": "ShoppingBasket",
        "color": "#f97316"
      },
      {
        "name": "Spices",
        "icon": "ShoppingBasket",
        "color": "#f97316"
      },
      {
        "name": "Snacks",
        "icon": "CakeSlice",
        "color": "#f97316"
      },
      {
        "name": "Biscuits",
        "icon": "CakeSlice",
        "color": "#f97316"
      },
      {
        "name": "Tea",
        "icon": "Coffee",
        "color": "#f97316"
      },
      {
        "name": "Coffee",
        "icon": "Coffee",
        "color": "#f97316"
      },
      {
        "name": "Juice",
        "icon": "CupSoda",
        "color": "#f97316"
      },
      {
        "name": "Soft Drinks",
        "icon": "CupSoda",
        "color": "#f97316"
      },
      {
        "name": "Restaurant",
        "icon": "Utensils",
        "color": "#f97316"
      },
      {
        "name": "Hotel Food",
        "icon": "Utensils",
        "color": "#f97316"
      },
      {
        "name": "Food Delivery",
        "icon": "Utensils",
        "color": "#f97316"
      },
      {
        "name": "Canteen",
        "icon": "Utensils",
        "color": "#f97316"
      },
      {
        "name": "Bakery",
        "icon": "CakeSlice",
        "color": "#f97316"
      },
      {
        "name": "Sweets",
        "icon": "CakeSlice",
        "color": "#f97316"
      },
      {
        "name": "Ice Cream",
        "icon": "CakeSlice",
        "color": "#f97316"
      },
      {
        "name": "Drinking Water",
        "icon": "Droplets",
        "color": "#f97316"
      },
      {
        "name": "Tiffin Service",
        "icon": "Utensils",
        "color": "#f97316"
      }
    ]
  },
  {
    "name": "Transport & Vehicle",
    "icon": "Car",
    "color": "#0284c7",
    "subs": [
      {
        "name": "Fuel",
        "icon": "Fuel",
        "color": "#0284c7"
      },
      {
        "name": "EV Charging",
        "icon": "PlugZap",
        "color": "#0284c7"
      },
      {
        "name": "Bus",
        "icon": "Bus",
        "color": "#0284c7"
      },
      {
        "name": "Metro",
        "icon": "TrainFront",
        "color": "#0284c7"
      },
      {
        "name": "Local Train",
        "icon": "TrainFront",
        "color": "#0284c7"
      },
      {
        "name": "Auto",
        "icon": "CarTaxiFront",
        "color": "#0284c7"
      },
      {
        "name": "Cab",
        "icon": "CarTaxiFront",
        "color": "#0284c7"
      },
      {
        "name": "Bike Taxi",
        "icon": "CarTaxiFront",
        "color": "#0284c7"
      },
      {
        "name": "Car Service",
        "icon": "Car",
        "color": "#0284c7"
      },
      {
        "name": "Bike Service",
        "icon": "Bike",
        "color": "#0284c7"
      },
      {
        "name": "Tyres",
        "icon": "Car",
        "color": "#0284c7"
      },
      {
        "name": "Battery",
        "icon": "Zap",
        "color": "#0284c7"
      },
      {
        "name": "Spare Parts",
        "icon": "Flower2",
        "color": "#0284c7"
      },
      {
        "name": "Washing",
        "icon": "WashingMachine",
        "color": "#0284c7"
      },
      {
        "name": "Parking",
        "icon": "Car",
        "color": "#0284c7"
      },
      {
        "name": "Toll",
        "icon": "Car",
        "color": "#0284c7"
      },
      {
        "name": "FASTag",
        "icon": "Fuel",
        "color": "#0284c7"
      },
      {
        "name": "Vehicle Insurance",
        "icon": "Car",
        "color": "#0284c7"
      },
      {
        "name": "Vehicle Tax",
        "icon": "Car",
        "color": "#0284c7"
      },
      {
        "name": "RC Transfer",
        "icon": "Car",
        "color": "#0284c7"
      },
      {
        "name": "PUC",
        "icon": "Car",
        "color": "#0284c7"
      },
      {
        "name": "Driving Licence",
        "icon": "Car",
        "color": "#0284c7"
      },
      {
        "name": "Helmet",
        "icon": "Car",
        "color": "#0284c7"
      },
      {
        "name": "Vehicle Accessories",
        "icon": "Car",
        "color": "#0284c7"
      },
      {
        "name": "Vehicle Loan EMI",
        "icon": "Car",
        "color": "#0284c7"
      }
    ]
  },
  {
    "name": "Shopping",
    "icon": "ShoppingBag",
    "color": "#db2777",
    "subs": [
      {
        "name": "Clothes",
        "icon": "Shirt",
        "color": "#db2777"
      },
      {
        "name": "Saree",
        "icon": "Shirt",
        "color": "#db2777"
      },
      {
        "name": "Shoes",
        "icon": "Footprints",
        "color": "#db2777"
      },
      {
        "name": "Slippers",
        "icon": "Footprints",
        "color": "#db2777"
      },
      {
        "name": "Watch",
        "icon": "Watch",
        "color": "#db2777"
      },
      {
        "name": "Bag",
        "icon": "Backpack",
        "color": "#db2777"
      },
      {
        "name": "Jewellery",
        "icon": "Gem",
        "color": "#db2777"
      },
      {
        "name": "Cosmetics Shopping",
        "icon": "ShoppingBag",
        "color": "#db2777"
      },
      {
        "name": "Electronics",
        "icon": "Laptop",
        "color": "#db2777"
      },
      {
        "name": "Mobile Phone",
        "icon": "Smartphone",
        "color": "#db2777"
      },
      {
        "name": "Laptop",
        "icon": "Laptop",
        "color": "#db2777"
      },
      {
        "name": "Tablet",
        "icon": "Laptop",
        "color": "#db2777"
      },
      {
        "name": "Headphones",
        "icon": "Smartphone",
        "color": "#db2777"
      },
      {
        "name": "Charger/Cable",
        "icon": "Smartphone",
        "color": "#db2777"
      },
      {
        "name": "Household Items",
        "icon": "Home",
        "color": "#db2777"
      },
      {
        "name": "Kitchen Items",
        "icon": "CookingPot",
        "color": "#db2777"
      },
      {
        "name": "Bedding",
        "icon": "Armchair",
        "color": "#db2777"
      },
      {
        "name": "Toys Shopping",
        "icon": "ShoppingBag",
        "color": "#db2777"
      },
      {
        "name": "Online Shopping",
        "icon": "ShoppingBag",
        "color": "#db2777"
      },
      {
        "name": "Festival Shopping",
        "icon": "ShoppingBag",
        "color": "#db2777"
      },
      {
        "name": "Wedding Shopping",
        "icon": "ShoppingBag",
        "color": "#db2777"
      }
    ]
  },
  {
    "name": "Personal Care & Beauty",
    "icon": "Sparkles",
    "color": "#e11d48",
    "subs": [
      {
        "name": "Haircut",
        "icon": "Scissors",
        "color": "#e11d48"
      },
      {
        "name": "Shaving",
        "icon": "Scissors",
        "color": "#e11d48"
      },
      {
        "name": "Salon",
        "icon": "Scissors",
        "color": "#e11d48"
      },
      {
        "name": "Facial",
        "icon": "Sparkles",
        "color": "#e11d48"
      },
      {
        "name": "Makeup",
        "icon": "Sparkles",
        "color": "#e11d48"
      },
      {
        "name": "Skincare",
        "icon": "Car",
        "color": "#e11d48"
      },
      {
        "name": "Hair Care",
        "icon": "Car",
        "color": "#e11d48"
      },
      {
        "name": "Perfume",
        "icon": "Sparkles",
        "color": "#e11d48"
      },
      {
        "name": "Toiletries",
        "icon": "ShoppingBasket",
        "color": "#e11d48"
      },
      {
        "name": "Soap/Shampoo",
        "icon": "Sparkles",
        "color": "#e11d48"
      },
      {
        "name": "Laundry",
        "icon": "WashingMachine",
        "color": "#e11d48"
      },
      {
        "name": "Dry Cleaning",
        "icon": "Sparkles",
        "color": "#e11d48"
      },
      {
        "name": "Tailor",
        "icon": "Shirt",
        "color": "#e11d48"
      },
      {
        "name": "Spa",
        "icon": "Flower2",
        "color": "#e11d48"
      },
      {
        "name": "Massage",
        "icon": "Flower2",
        "color": "#e11d48"
      },
      {
        "name": "Tattoo/Piercing",
        "icon": "Sparkles",
        "color": "#e11d48"
      }
    ]
  },
  {
    "name": "Health & Medical",
    "icon": "HeartPulse",
    "color": "#dc2626",
    "subs": [
      {
        "name": "Doctor Visit",
        "icon": "Stethoscope",
        "color": "#dc2626"
      },
      {
        "name": "Medicine",
        "icon": "Pill",
        "color": "#dc2626"
      },
      {
        "name": "Hospital",
        "icon": "Stethoscope",
        "color": "#dc2626"
      },
      {
        "name": "Surgery",
        "icon": "Stethoscope",
        "color": "#dc2626"
      },
      {
        "name": "Lab Test",
        "icon": "Microscope",
        "color": "#dc2626"
      },
      {
        "name": "Scan/X-Ray",
        "icon": "Microscope",
        "color": "#dc2626"
      },
      {
        "name": "Dental",
        "icon": "Stethoscope",
        "color": "#dc2626"
      },
      {
        "name": "Eye Check",
        "icon": "Glasses",
        "color": "#dc2626"
      },
      {
        "name": "Glasses",
        "icon": "Glasses",
        "color": "#dc2626"
      },
      {
        "name": "Contact Lens",
        "icon": "Glasses",
        "color": "#dc2626"
      },
      {
        "name": "Physiotherapy",
        "icon": "Leaf",
        "color": "#dc2626"
      },
      {
        "name": "Ayurveda",
        "icon": "Leaf",
        "color": "#dc2626"
      },
      {
        "name": "Homeopathy",
        "icon": "Leaf",
        "color": "#dc2626"
      },
      {
        "name": "Mental Health",
        "icon": "Stethoscope",
        "color": "#dc2626"
      },
      {
        "name": "Vaccination",
        "icon": "Stethoscope",
        "color": "#dc2626"
      },
      {
        "name": "Medical Equipment",
        "icon": "Stethoscope",
        "color": "#dc2626"
      },
      {
        "name": "Ambulance",
        "icon": "Stethoscope",
        "color": "#dc2626"
      },
      {
        "name": "Health Checkup",
        "icon": "Stethoscope",
        "color": "#dc2626"
      }
    ]
  },
  {
    "name": "Fitness & Sports",
    "icon": "Dumbbell",
    "color": "#16a34a",
    "subs": [
      {
        "name": "Gym",
        "icon": "Dumbbell",
        "color": "#16a34a"
      },
      {
        "name": "Yoga",
        "icon": "Flower2",
        "color": "#16a34a"
      },
      {
        "name": "Zumba/Dance",
        "icon": "Flower2",
        "color": "#16a34a"
      },
      {
        "name": "Swimming",
        "icon": "Waves",
        "color": "#16a34a"
      },
      {
        "name": "Sports Fees",
        "icon": "Trophy",
        "color": "#16a34a"
      },
      {
        "name": "Sports Equipment",
        "icon": "Trophy",
        "color": "#16a34a"
      },
      {
        "name": "Cricket",
        "icon": "Trophy",
        "color": "#16a34a"
      },
      {
        "name": "Football",
        "icon": "Trophy",
        "color": "#16a34a"
      },
      {
        "name": "Badminton",
        "icon": "Trophy",
        "color": "#16a34a"
      },
      {
        "name": "Running Shoes",
        "icon": "Footprints",
        "color": "#16a34a"
      },
      {
        "name": "Protein/Supplements",
        "icon": "Dumbbell",
        "color": "#16a34a"
      },
      {
        "name": "Fitness App",
        "icon": "Dumbbell",
        "color": "#16a34a"
      }
    ]
  },
  {
    "name": "Education & Learning",
    "icon": "GraduationCap",
    "color": "#7c3aed",
    "subs": [
      {
        "name": "School Fees",
        "icon": "GraduationCap",
        "color": "#7c3aed"
      },
      {
        "name": "College Fees",
        "icon": "GraduationCap",
        "color": "#7c3aed"
      },
      {
        "name": "Tuition",
        "icon": "GraduationCap",
        "color": "#7c3aed"
      },
      {
        "name": "Coaching",
        "icon": "GraduationCap",
        "color": "#7c3aed"
      },
      {
        "name": "Books",
        "icon": "GraduationCap",
        "color": "#7c3aed"
      },
      {
        "name": "Notebooks",
        "icon": "GraduationCap",
        "color": "#7c3aed"
      },
      {
        "name": "Stationery",
        "icon": "GraduationCap",
        "color": "#7c3aed"
      },
      {
        "name": "Exam Fees",
        "icon": "GraduationCap",
        "color": "#7c3aed"
      },
      {
        "name": "Application Fees",
        "icon": "ReceiptText",
        "color": "#7c3aed"
      },
      {
        "name": "Online Course",
        "icon": "GraduationCap",
        "color": "#7c3aed"
      },
      {
        "name": "Certification",
        "icon": "GraduationCap",
        "color": "#7c3aed"
      },
      {
        "name": "Skill Course",
        "icon": "GraduationCap",
        "color": "#7c3aed"
      },
      {
        "name": "Language Course",
        "icon": "GraduationCap",
        "color": "#7c3aed"
      },
      {
        "name": "Hostel Fees",
        "icon": "Home",
        "color": "#7c3aed"
      },
      {
        "name": "School Bus",
        "icon": "Bus",
        "color": "#7c3aed"
      },
      {
        "name": "Uniform",
        "icon": "Shirt",
        "color": "#7c3aed"
      },
      {
        "name": "School Bag",
        "icon": "Backpack",
        "color": "#7c3aed"
      },
      {
        "name": "Project/Assignment",
        "icon": "GraduationCap",
        "color": "#7c3aed"
      },
      {
        "name": "Library",
        "icon": "GraduationCap",
        "color": "#7c3aed"
      }
    ]
  },
  {
    "name": "Children & Baby",
    "icon": "Baby",
    "color": "#f472b6",
    "subs": [
      {
        "name": "Baby Food",
        "icon": "Baby",
        "color": "#f472b6"
      },
      {
        "name": "Diapers",
        "icon": "Baby",
        "color": "#f472b6"
      },
      {
        "name": "Baby Clothes",
        "icon": "Shirt",
        "color": "#f472b6"
      },
      {
        "name": "Toys",
        "icon": "Blocks",
        "color": "#f472b6"
      },
      {
        "name": "Baby Care",
        "icon": "Car",
        "color": "#f472b6"
      },
      {
        "name": "Daycare",
        "icon": "Car",
        "color": "#f472b6"
      },
      {
        "name": "Nanny",
        "icon": "Baby",
        "color": "#f472b6"
      },
      {
        "name": "Children Medicine",
        "icon": "Pill",
        "color": "#f472b6"
      },
      {
        "name": "Children Activities",
        "icon": "Baby",
        "color": "#f472b6"
      },
      {
        "name": "Birthday Party",
        "icon": "PartyPopper",
        "color": "#f472b6"
      },
      {
        "name": "Pocket Money",
        "icon": "Baby",
        "color": "#f472b6"
      },
      {
        "name": "Kids Haircut",
        "icon": "Scissors",
        "color": "#f472b6"
      }
    ]
  },
  {
    "name": "Family & Parents",
    "icon": "Users",
    "color": "#0891b2",
    "subs": [
      {
        "name": "Parents Support",
        "icon": "Home",
        "color": "#0891b2"
      },
      {
        "name": "Family Support",
        "icon": "Users",
        "color": "#0891b2"
      },
      {
        "name": "Spouse Expense",
        "icon": "Users",
        "color": "#0891b2"
      },
      {
        "name": "Sibling Support",
        "icon": "Users",
        "color": "#0891b2"
      },
      {
        "name": "Elder Care",
        "icon": "Car",
        "color": "#0891b2"
      },
      {
        "name": "Family Function",
        "icon": "Users",
        "color": "#0891b2"
      },
      {
        "name": "Family Travel",
        "icon": "Users",
        "color": "#0891b2"
      },
      {
        "name": "Family Gifts",
        "icon": "Users",
        "color": "#0891b2"
      },
      {
        "name": "Household Contribution",
        "icon": "Home",
        "color": "#0891b2"
      }
    ]
  },
  {
    "name": "Pets & Animals",
    "icon": "PawPrint",
    "color": "#ca8a04",
    "subs": [
      {
        "name": "Pet Food",
        "icon": "PawPrint",
        "color": "#ca8a04"
      },
      {
        "name": "Vet Doctor",
        "icon": "Stethoscope",
        "color": "#ca8a04"
      },
      {
        "name": "Pet Medicine",
        "icon": "Pill",
        "color": "#ca8a04"
      },
      {
        "name": "Pet Grooming",
        "icon": "PawPrint",
        "color": "#ca8a04"
      },
      {
        "name": "Pet Toys",
        "icon": "Blocks",
        "color": "#ca8a04"
      },
      {
        "name": "Pet Accessories",
        "icon": "PawPrint",
        "color": "#ca8a04"
      },
      {
        "name": "Pet Boarding",
        "icon": "PawPrint",
        "color": "#ca8a04"
      },
      {
        "name": "Aquarium",
        "icon": "PawPrint",
        "color": "#ca8a04"
      },
      {
        "name": "Birds",
        "icon": "PawPrint",
        "color": "#ca8a04"
      },
      {
        "name": "Cattle Feed",
        "icon": "PawPrint",
        "color": "#ca8a04"
      },
      {
        "name": "Animal Care",
        "icon": "Car",
        "color": "#ca8a04"
      }
    ]
  },
  {
    "name": "Entertainment & Fun",
    "icon": "Clapperboard",
    "color": "#9333ea",
    "subs": [
      {
        "name": "Movies",
        "icon": "Clapperboard",
        "color": "#9333ea"
      },
      {
        "name": "OTT Streaming",
        "icon": "Clapperboard",
        "color": "#9333ea"
      },
      {
        "name": "Music Streaming",
        "icon": "Clapperboard",
        "color": "#9333ea"
      },
      {
        "name": "Games",
        "icon": "Gamepad2",
        "color": "#9333ea"
      },
      {
        "name": "Gaming Subscription",
        "icon": "Gamepad2",
        "color": "#9333ea"
      },
      {
        "name": "Events",
        "icon": "Clapperboard",
        "color": "#9333ea"
      },
      {
        "name": "Concert",
        "icon": "Clapperboard",
        "color": "#9333ea"
      },
      {
        "name": "Theatre",
        "icon": "Clapperboard",
        "color": "#9333ea"
      },
      {
        "name": "Sports Match",
        "icon": "Trophy",
        "color": "#9333ea"
      },
      {
        "name": "Amusement Park",
        "icon": "PartyPopper",
        "color": "#9333ea"
      },
      {
        "name": "Outing",
        "icon": "PartyPopper",
        "color": "#9333ea"
      },
      {
        "name": "Party",
        "icon": "PartyPopper",
        "color": "#9333ea"
      },
      {
        "name": "Alcohol",
        "icon": "Wine",
        "color": "#9333ea"
      },
      {
        "name": "Tobacco",
        "icon": "Cigarette",
        "color": "#9333ea"
      },
      {
        "name": "Hobbies",
        "icon": "Clapperboard",
        "color": "#9333ea"
      },
      {
        "name": "Photography",
        "icon": "Camera",
        "color": "#9333ea"
      },
      {
        "name": "Books/Magazines",
        "icon": "GraduationCap",
        "color": "#9333ea"
      }
    ]
  },
  {
    "name": "Travel & Stay",
    "icon": "Plane",
    "color": "#0ea5e9",
    "subs": [
      {
        "name": "Flight",
        "icon": "Plane",
        "color": "#0ea5e9"
      },
      {
        "name": "Train Ticket",
        "icon": "TrainFront",
        "color": "#0ea5e9"
      },
      {
        "name": "Bus Ticket",
        "icon": "Bus",
        "color": "#0ea5e9"
      },
      {
        "name": "Hotel",
        "icon": "Plane",
        "color": "#0ea5e9"
      },
      {
        "name": "Resort",
        "icon": "Plane",
        "color": "#0ea5e9"
      },
      {
        "name": "Homestay",
        "icon": "Plane",
        "color": "#0ea5e9"
      },
      {
        "name": "Holiday Package",
        "icon": "Plane",
        "color": "#0ea5e9"
      },
      {
        "name": "Sightseeing",
        "icon": "Plane",
        "color": "#0ea5e9"
      },
      {
        "name": "Tour Guide",
        "icon": "Plane",
        "color": "#0ea5e9"
      },
      {
        "name": "Travel Food",
        "icon": "Utensils",
        "color": "#0ea5e9"
      },
      {
        "name": "Travel Cab",
        "icon": "CarTaxiFront",
        "color": "#0ea5e9"
      },
      {
        "name": "Travel Shopping",
        "icon": "ShoppingBag",
        "color": "#0ea5e9"
      },
      {
        "name": "Visa",
        "icon": "Plane",
        "color": "#0ea5e9"
      },
      {
        "name": "Passport",
        "icon": "Trophy",
        "color": "#0ea5e9"
      },
      {
        "name": "Travel Insurance",
        "icon": "Plane",
        "color": "#0ea5e9"
      },
      {
        "name": "Luggage",
        "icon": "Backpack",
        "color": "#0ea5e9"
      }
    ]
  },
  {
    "name": "Festivals, Events & Gifts",
    "icon": "Gift",
    "color": "#d97706",
    "subs": [
      {
        "name": "Pongal",
        "icon": "Gift",
        "color": "#d97706"
      },
      {
        "name": "Diwali",
        "icon": "Gift",
        "color": "#d97706"
      },
      {
        "name": "Christmas",
        "icon": "Gift",
        "color": "#d97706"
      },
      {
        "name": "New Year",
        "icon": "Gift",
        "color": "#d97706"
      },
      {
        "name": "Ramadan/Eid",
        "icon": "Gift",
        "color": "#d97706"
      },
      {
        "name": "Onam",
        "icon": "Gift",
        "color": "#d97706"
      },
      {
        "name": "Holi",
        "icon": "Gift",
        "color": "#d97706"
      },
      {
        "name": "Raksha Bandhan",
        "icon": "Gift",
        "color": "#d97706"
      },
      {
        "name": "Birthday Gift",
        "icon": "Gift",
        "color": "#d97706"
      },
      {
        "name": "Wedding Gift",
        "icon": "Gift",
        "color": "#d97706"
      },
      {
        "name": "Anniversary Gift",
        "icon": "Gift",
        "color": "#d97706"
      },
      {
        "name": "Baby Shower",
        "icon": "Baby",
        "color": "#d97706"
      },
      {
        "name": "Housewarming",
        "icon": "Home",
        "color": "#d97706"
      },
      {
        "name": "Flowers",
        "icon": "Gift",
        "color": "#d97706"
      },
      {
        "name": "Gift Card",
        "icon": "Car",
        "color": "#d97706"
      },
      {
        "name": "Return Gift",
        "icon": "Gift",
        "color": "#d97706"
      },
      {
        "name": "Decoration",
        "icon": "Armchair",
        "color": "#d97706"
      }
    ]
  },
  {
    "name": "Religion & Giving",
    "icon": "HeartHandshake",
    "color": "#65a30d",
    "subs": [
      {
        "name": "Temple Donation",
        "icon": "HeartHandshake",
        "color": "#65a30d"
      },
      {
        "name": "Church Donation",
        "icon": "HeartHandshake",
        "color": "#65a30d"
      },
      {
        "name": "Mosque Donation",
        "icon": "HeartHandshake",
        "color": "#65a30d"
      },
      {
        "name": "Charity",
        "icon": "HeartHandshake",
        "color": "#65a30d"
      },
      {
        "name": "NGO Donation",
        "icon": "HeartHandshake",
        "color": "#65a30d"
      },
      {
        "name": "Religious Function",
        "icon": "PartyPopper",
        "color": "#65a30d"
      },
      {
        "name": "Pooja Items",
        "icon": "HeartHandshake",
        "color": "#65a30d"
      },
      {
        "name": "Prasadam",
        "icon": "HeartHandshake",
        "color": "#65a30d"
      },
      {
        "name": "Pilgrimage",
        "icon": "HeartHandshake",
        "color": "#65a30d"
      },
      {
        "name": "Community Contribution",
        "icon": "HeartHandshake",
        "color": "#65a30d"
      },
      {
        "name": "Crowdfunding Help",
        "icon": "HeartHandshake",
        "color": "#65a30d"
      }
    ]
  },
  {
    "name": "Work & Career",
    "icon": "Briefcase",
    "color": "#475569",
    "subs": [
      {
        "name": "Office Food",
        "icon": "Utensils",
        "color": "#475569"
      },
      {
        "name": "Work Travel",
        "icon": "Plane",
        "color": "#475569"
      },
      {
        "name": "Office Supplies",
        "icon": "Briefcase",
        "color": "#475569"
      },
      {
        "name": "Printing",
        "icon": "Printer",
        "color": "#475569"
      },
      {
        "name": "Courier",
        "icon": "Package",
        "color": "#475569"
      },
      {
        "name": "Uniform for Work",
        "icon": "Shirt",
        "color": "#475569"
      },
      {
        "name": "Professional Course",
        "icon": "GraduationCap",
        "color": "#475569"
      },
      {
        "name": "Interview Expense",
        "icon": "Briefcase",
        "color": "#475569"
      },
      {
        "name": "Resume Service",
        "icon": "Briefcase",
        "color": "#475569"
      },
      {
        "name": "Job Portal",
        "icon": "Briefcase",
        "color": "#475569"
      },
      {
        "name": "Work Software",
        "icon": "Wifi",
        "color": "#475569"
      },
      {
        "name": "Laptop Repair",
        "icon": "Wrench",
        "color": "#475569"
      },
      {
        "name": "Phone for Work",
        "icon": "Smartphone",
        "color": "#475569"
      }
    ]
  },
  {
    "name": "Business & Freelance",
    "icon": "Store",
    "color": "#0f766e",
    "subs": [
      {
        "name": "Business Rent",
        "icon": "Home",
        "color": "#0f766e"
      },
      {
        "name": "Staff Salary",
        "icon": "Store",
        "color": "#0f766e"
      },
      {
        "name": "Raw Material",
        "icon": "Store",
        "color": "#0f766e"
      },
      {
        "name": "Inventory/Stock",
        "icon": "Store",
        "color": "#0f766e"
      },
      {
        "name": "Packaging",
        "icon": "Store",
        "color": "#0f766e"
      },
      {
        "name": "Delivery Cost",
        "icon": "Store",
        "color": "#0f766e"
      },
      {
        "name": "Marketing/Ads",
        "icon": "Store",
        "color": "#0f766e"
      },
      {
        "name": "Website/Domain",
        "icon": "Wifi",
        "color": "#0f766e"
      },
      {
        "name": "Hosting",
        "icon": "Wifi",
        "color": "#0f766e"
      },
      {
        "name": "Software Subscription",
        "icon": "Wifi",
        "color": "#0f766e"
      },
      {
        "name": "Business Travel",
        "icon": "Bus",
        "color": "#0f766e"
      },
      {
        "name": "Client Meeting",
        "icon": "Store",
        "color": "#0f766e"
      },
      {
        "name": "GST/Tax",
        "icon": "ReceiptText",
        "color": "#0f766e"
      },
      {
        "name": "CA Fees",
        "icon": "ReceiptText",
        "color": "#0f766e"
      },
      {
        "name": "Licence/Registration",
        "icon": "ShoppingBasket",
        "color": "#0f766e"
      },
      {
        "name": "Equipment",
        "icon": "Store",
        "color": "#0f766e"
      },
      {
        "name": "Office Internet",
        "icon": "Wifi",
        "color": "#0f766e"
      },
      {
        "name": "Business Phone",
        "icon": "Smartphone",
        "color": "#0f766e"
      }
    ]
  },
  {
    "name": "Technology & Subscriptions",
    "icon": "Smartphone",
    "color": "#2563eb",
    "subs": [
      {
        "name": "Mobile Apps",
        "icon": "Smartphone",
        "color": "#2563eb"
      },
      {
        "name": "Cloud Storage",
        "icon": "Wifi",
        "color": "#2563eb"
      },
      {
        "name": "Software",
        "icon": "Wifi",
        "color": "#2563eb"
      },
      {
        "name": "AI Tools",
        "icon": "Wifi",
        "color": "#2563eb"
      },
      {
        "name": "Antivirus",
        "icon": "Wifi",
        "color": "#2563eb"
      },
      {
        "name": "Website",
        "icon": "Wifi",
        "color": "#2563eb"
      },
      {
        "name": "Domain",
        "icon": "Wifi",
        "color": "#2563eb"
      },
      {
        "name": "Hosting",
        "icon": "Wifi",
        "color": "#2563eb"
      },
      {
        "name": "Email Service",
        "icon": "Wifi",
        "color": "#2563eb"
      },
      {
        "name": "OTT Subscription",
        "icon": "Clapperboard",
        "color": "#2563eb"
      },
      {
        "name": "Music Subscription",
        "icon": "Music",
        "color": "#2563eb"
      },
      {
        "name": "News Subscription",
        "icon": "Smartphone",
        "color": "#2563eb"
      },
      {
        "name": "Fitness Subscription",
        "icon": "Dumbbell",
        "color": "#2563eb"
      },
      {
        "name": "Learning Subscription",
        "icon": "Smartphone",
        "color": "#2563eb"
      },
      {
        "name": "Gaming Subscription",
        "icon": "Gamepad2",
        "color": "#2563eb"
      },
      {
        "name": "Membership",
        "icon": "Smartphone",
        "color": "#2563eb"
      }
    ]
  },
  {
    "name": "Loans, EMI & Credit",
    "icon": "Landmark",
    "color": "#b45309",
    "subs": [
      {
        "name": "Home Loan EMI",
        "icon": "Home",
        "color": "#b45309"
      },
      {
        "name": "Car Loan EMI",
        "icon": "Car",
        "color": "#b45309"
      },
      {
        "name": "Bike Loan EMI",
        "icon": "Bike",
        "color": "#b45309"
      },
      {
        "name": "Personal Loan EMI",
        "icon": "Landmark",
        "color": "#b45309"
      },
      {
        "name": "Education Loan EMI",
        "icon": "GraduationCap",
        "color": "#b45309"
      },
      {
        "name": "Gold Loan",
        "icon": "Gem",
        "color": "#b45309"
      },
      {
        "name": "Credit Card Bill",
        "icon": "Car",
        "color": "#b45309"
      },
      {
        "name": "Credit Card Interest",
        "icon": "Car",
        "color": "#b45309"
      },
      {
        "name": "BNPL",
        "icon": "Landmark",
        "color": "#b45309"
      },
      {
        "name": "Loan Processing Fee",
        "icon": "Landmark",
        "color": "#b45309"
      },
      {
        "name": "Prepayment",
        "icon": "Landmark",
        "color": "#b45309"
      },
      {
        "name": "Debt Repayment",
        "icon": "Landmark",
        "color": "#b45309"
      },
      {
        "name": "Interest Paid",
        "icon": "Landmark",
        "color": "#b45309"
      }
    ]
  },
  {
    "name": "Insurance & Protection",
    "icon": "ShieldCheck",
    "color": "#047857",
    "subs": [
      {
        "name": "Term Insurance",
        "icon": "ShieldCheck",
        "color": "#047857"
      },
      {
        "name": "Life Insurance",
        "icon": "ShieldCheck",
        "color": "#047857"
      },
      {
        "name": "Health Insurance",
        "icon": "ShieldCheck",
        "color": "#047857"
      },
      {
        "name": "Vehicle Insurance",
        "icon": "Car",
        "color": "#047857"
      },
      {
        "name": "Home Insurance",
        "icon": "ShieldCheck",
        "color": "#047857"
      },
      {
        "name": "Travel Insurance",
        "icon": "Plane",
        "color": "#047857"
      },
      {
        "name": "Accidental Insurance",
        "icon": "Stethoscope",
        "color": "#047857"
      },
      {
        "name": "Child Plan",
        "icon": "ShieldCheck",
        "color": "#047857"
      },
      {
        "name": "Pension Plan",
        "icon": "ShieldCheck",
        "color": "#047857"
      },
      {
        "name": "Insurance Renewal",
        "icon": "ShieldCheck",
        "color": "#047857"
      }
    ]
  },
  {
    "name": "Taxes, Fees & Government",
    "icon": "ReceiptText",
    "color": "#334155",
    "subs": [
      {
        "name": "Income Tax",
        "icon": "ReceiptText",
        "color": "#334155"
      },
      {
        "name": "GST",
        "icon": "ReceiptText",
        "color": "#334155"
      },
      {
        "name": "Property Tax",
        "icon": "ReceiptText",
        "color": "#334155"
      },
      {
        "name": "Road Tax",
        "icon": "ReceiptText",
        "color": "#334155"
      },
      {
        "name": "Municipal Tax",
        "icon": "ReceiptText",
        "color": "#334155"
      },
      {
        "name": "Government Fees",
        "icon": "ReceiptText",
        "color": "#334155"
      },
      {
        "name": "Certificate Fees",
        "icon": "ReceiptText",
        "color": "#334155"
      },
      {
        "name": "Passport Fees",
        "icon": "Trophy",
        "color": "#334155"
      },
      {
        "name": "Licence Fees",
        "icon": "Store",
        "color": "#334155"
      },
      {
        "name": "Court/Legal Fees",
        "icon": "ReceiptText",
        "color": "#334155"
      },
      {
        "name": "Stamp Duty",
        "icon": "ReceiptText",
        "color": "#334155"
      },
      {
        "name": "Registration Fees",
        "icon": "ShoppingBasket",
        "color": "#334155"
      },
      {
        "name": "Fine/Penalty",
        "icon": "ReceiptText",
        "color": "#334155"
      },
      {
        "name": "Challan",
        "icon": "ReceiptText",
        "color": "#334155"
      }
    ]
  },
  {
    "name": "Agriculture & Village",
    "icon": "Sprout",
    "color": "#4d7c0f",
    "subs": [
      {
        "name": "Seeds",
        "icon": "Sprout",
        "color": "#4d7c0f"
      },
      {
        "name": "Fertilizer",
        "icon": "Sprout",
        "color": "#4d7c0f"
      },
      {
        "name": "Pesticide",
        "icon": "Sparkles",
        "color": "#4d7c0f"
      },
      {
        "name": "Farm Labour",
        "icon": "Microscope",
        "color": "#4d7c0f"
      },
      {
        "name": "Tractor",
        "icon": "Sprout",
        "color": "#4d7c0f"
      },
      {
        "name": "Irrigation",
        "icon": "Droplets",
        "color": "#4d7c0f"
      },
      {
        "name": "Borewell",
        "icon": "Droplets",
        "color": "#4d7c0f"
      },
      {
        "name": "Cattle",
        "icon": "PawPrint",
        "color": "#4d7c0f"
      },
      {
        "name": "Poultry",
        "icon": "PawPrint",
        "color": "#4d7c0f"
      },
      {
        "name": "Farm Equipment",
        "icon": "Store",
        "color": "#4d7c0f"
      },
      {
        "name": "Transport to Market",
        "icon": "Trophy",
        "color": "#4d7c0f"
      },
      {
        "name": "Land Lease",
        "icon": "Sprout",
        "color": "#4d7c0f"
      },
      {
        "name": "Crop Insurance",
        "icon": "ShieldCheck",
        "color": "#4d7c0f"
      }
    ]
  },
  {
    "name": "Home Services & Repairs",
    "icon": "Wrench",
    "color": "#c2410c",
    "subs": [
      {
        "name": "AC Service",
        "icon": "Refrigerator",
        "color": "#c2410c"
      },
      {
        "name": "Fridge Repair",
        "icon": "Refrigerator",
        "color": "#c2410c"
      },
      {
        "name": "Washing Machine Repair",
        "icon": "Refrigerator",
        "color": "#c2410c"
      },
      {
        "name": "TV Repair",
        "icon": "Refrigerator",
        "color": "#c2410c"
      },
      {
        "name": "RO Service",
        "icon": "Refrigerator",
        "color": "#c2410c"
      },
      {
        "name": "Geyser Service",
        "icon": "Refrigerator",
        "color": "#c2410c"
      },
      {
        "name": "Chimney Service",
        "icon": "Refrigerator",
        "color": "#c2410c"
      },
      {
        "name": "Sofa Cleaning",
        "icon": "Sparkles",
        "color": "#c2410c"
      },
      {
        "name": "Deep Cleaning",
        "icon": "Sparkles",
        "color": "#c2410c"
      },
      {
        "name": "Bathroom Cleaning",
        "icon": "Sparkles",
        "color": "#c2410c"
      },
      {
        "name": "Kitchen Cleaning",
        "icon": "Sparkles",
        "color": "#c2410c"
      },
      {
        "name": "Locksmith",
        "icon": "Wrench",
        "color": "#c2410c"
      },
      {
        "name": "Key Making",
        "icon": "Wrench",
        "color": "#c2410c"
      }
    ]
  },
  {
    "name": "Other & Emergency",
    "icon": "CircleEllipsis",
    "color": "#64748b",
    "subs": [
      {
        "name": "Miscellaneous",
        "icon": "CircleEllipsis",
        "color": "#64748b"
      },
      {
        "name": "Emergency",
        "icon": "Siren",
        "color": "#64748b"
      },
      {
        "name": "Unexpected Expense",
        "icon": "Siren",
        "color": "#64748b"
      },
      {
        "name": "Lost/Stolen",
        "icon": "Siren",
        "color": "#64748b"
      },
      {
        "name": "Cash Adjustment",
        "icon": "CircleEllipsis",
        "color": "#64748b"
      },
      {
        "name": "Rounding",
        "icon": "CircleEllipsis",
        "color": "#64748b"
      },
      {
        "name": "Custom Expense",
        "icon": "CircleEllipsis",
        "color": "#64748b"
      }
    ]
  }
];

export const COMMON_CATEGORY_VALUES = [
  'Food & Groceries › Groceries','Food & Groceries › Restaurant','Food & Groceries › Tea','Home & Housing › Rent','Utilities & Bills › Electricity','Utilities & Bills › Mobile Recharge','Transport & Vehicle › Fuel','Transport & Vehicle › Cab','Shopping › Clothes','Health & Medical › Medicine','Education & Learning › School Fees','Entertainment & Fun › OTT Streaming','Loans, EMI & Credit › Credit Card Bill','Other & Emergency › Miscellaneous',
];

export const categoryValue = (main: string, sub: string) => `${main} › ${sub}`;
const norm = (v?: string | null) => (v || '').trim().toLowerCase().replace(/\s+/g, ' ');
const LEGACY_MAIN: Record<string,string> = {
  food:'Food & Groceries', bills:'Utilities & Bills', bill:'Utilities & Bills', travel:'Travel & Stay', transport:'Transport & Vehicle', shopping:'Shopping', entertainment:'Entertainment & Fun', health:'Health & Medical', education:'Education & Learning', home:'Home & Housing', housing:'Home & Housing', other:'Other & Emergency', family:'Family & Parents', children:'Children & Baby', personal:'Personal Care & Beauty', subscriptions:'Technology & Subscriptions', subscription:'Technology & Subscriptions', loans:'Loans, EMI & Credit', loan:'Loans, EMI & Credit', insurance:'Insurance & Protection', work:'Work & Career', business:'Business & Freelance', pets:'Pets & Animals', fitness:'Fitness & Sports', gifts:'Festivals, Events & Gifts', festival:'Festivals, Events & Gifts', festivals:'Festivals, Events & Gifts',
};
const LEGACY_SUB: Record<string,string> = { petrol:'Fuel', diesel:'Fuel', grocery:'Groceries', groceries:'Groceries', dining:'Restaurant', 'eating out':'Restaurant', recharge:'Mobile Recharge', netflix:'OTT Streaming', 'credit card':'Credit Card Bill', emi:'Personal Loan EMI' };

export function loadCustomCategories(): CategoryMain[] {
  if (typeof window === 'undefined') return [];
  const merged = new Map<string, CategoryMain>();
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key?.startsWith('xpenzy-custom-categories:')) continue;
      const parsed = JSON.parse(window.localStorage.getItem(key) || '[]') as CategoryMain[];
      for (const main of parsed) {
        const existing = merged.get(norm(main.name));
        if (!existing) { merged.set(norm(main.name), { ...main, subs: [...main.subs] }); continue; }
        for (const sub of main.subs) {
          const idx = existing.subs.findIndex((item) => norm(item.name) === norm(sub.name));
          if (idx >= 0) existing.subs[idx] = sub; else existing.subs.push(sub);
        }
        if (main.custom) { existing.icon = main.icon; existing.color = main.color; existing.custom = true; }
      }
    }
  } catch { return []; }
  return [...merged.values()];
}

export function resolveCategory(value?: string | null, subcategory?: string | null, custom?: CategoryMain[]): CategorySelection {
  const customList = custom ?? loadCustomCategories();
  const raw = (value || '').trim();
  const all = [...CATEGORY_TAXONOMY, ...customList];
  const make = (m: CategoryMain, s: CategorySub): CategorySelection => ({ main:m.name, sub:s.name, value:categoryValue(m.name,s.name), icon:s.icon, color:s.color, custom:!!(m.custom||s.custom) });
  if (raw.includes('›')) {
    const [mainName, subName] = raw.split('›').map(x=>x.trim());
    const mains = all.filter(m=>norm(m.name)===norm(mainName));
    const main = mains.find(m=>m.subs.some(s=>norm(s.name)===norm(subName))) || mains[0];
    const sub = main?.subs.find(s=>norm(s.name)===norm(subName));
    if (main && sub) return make(main,sub);
    return { main:mainName||'Other & Emergency', sub:subName||raw, value:categoryValue(mainName||'Other & Emergency',subName||raw), icon:main?.icon||'CircleEllipsis', color:main?.color||'#64748b', custom:true };
  }
  const subHint = norm(subcategory);
  if (subHint && subHint !== 'general') {
    for (const main of all) { const sub=main.subs.find(s=>norm(s.name)===subHint); if(sub && (norm(main.name)===norm(raw)||LEGACY_MAIN[norm(raw)]===main.name)) return make(main,sub); }
  }
  const wantedSub = LEGACY_SUB[norm(raw)] || raw;
  for (const main of all) { const sub=main.subs.find(s=>norm(s.name)===norm(wantedSub)); if(sub) return make(main,sub); }
  const legacyMainName = LEGACY_MAIN[norm(raw)] || all.find(m=>norm(m.name)===norm(raw))?.name;
  if (legacyMainName) {
    const main=all.find(m=>m.name===legacyMainName)!;
    const preferred: Record<string,string>={'Food & Groceries':'Groceries','Utilities & Bills':'Electricity','Travel & Stay':'Holiday Package','Entertainment & Fun':'Movies','Other & Emergency':'Miscellaneous'};
    const sub=main.subs.find(s=>s.name===preferred[main.name]) || main.subs[0];
    return make(main,sub);
  }
  const other=all.find(m=>m.name==='Other & Emergency')!;
  return { main:other.name, sub:raw||'Miscellaneous', value:categoryValue(other.name,raw||'Miscellaneous'), icon:'CircleEllipsis', color:other.color, custom:!!raw };
}

export function categoryMatchesBudget(expenseCategory?: string|null, expenseSubcategory?: string|null, customCategory?: string|null, budgetCategory?: string|null): boolean {
  if (!budgetCategory) return false;
  if (norm(expenseCategory)===norm(budgetCategory) || norm(customCategory)===norm(budgetCategory)) return true;
  const expense=resolveCategory(customCategory||expenseCategory, expenseSubcategory);
  const budget=resolveCategory(budgetCategory);
  const expenseRaw=norm(customCategory||expenseCategory);
  const expenseIsMainOnly = !(customCategory||expenseCategory||'').includes('›') && (!!LEGACY_MAIN[expenseRaw] || CATEGORY_TAXONOMY.some(m=>norm(m.name)===expenseRaw));
  if (expenseIsMainOnly && budgetCategory.includes('›')) return false;
  if (expense.value===budget.value) return true;
  const budgetRaw=norm(budgetCategory);
  const budgetIsMainOnly = !budgetCategory.includes('›') && (!!LEGACY_MAIN[budgetRaw] || CATEGORY_TAXONOMY.some(m=>norm(m.name)===budgetRaw));
  if (budgetIsMainOnly && expense.main===budget.main) return true;
  const budgetIsSubOnly = !budgetCategory.includes('›') && !budgetIsMainOnly;
  return budgetIsSubOnly && (norm(expenseCategory)===norm(budget.sub) || norm(customCategory)===norm(budget.sub) || norm(expenseSubcategory)===norm(budget.sub));
}

export const canonicalCategoryKey = (value?: string | null) => norm(resolveCategory(value).value);

export const categoryDisplay = (value?: string|null, subcategory?: string|null) => {
  const r=resolveCategory(value,subcategory); return { ...r, label:r.sub, detail:r.main };
};
